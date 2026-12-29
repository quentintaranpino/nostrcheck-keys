/**
 * The keys. On disk each one is an ncryptsec under the password of the vault.
 * In clear they are only in `storage.session`, which stays in memory, is closed
 * to content scripts and goes away with the browser. The password is not kept.
 */
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { decode, nsecEncode } from 'nostr-tools/nip19';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { t } from '../shared/i18n';
import { plain } from '../shared/text';
import type { AppState, StoredKey } from '../shared/types';
import { api } from './api';
import { MAX_LOG_N, MIN_PASSWORD, costOf, isWhole, open, seal } from './sealed';
import { change, changeAll, read } from './store';

interface Session { secrets: Record<string, string> }

const ALARM = 'lock';
const MAX_KEYS = 30;
// As many as there are in the stylesheet.
const COLORS = 8;

const onLock = new Set<() => void>();

// Goes up each time it locks, so that what began before doesn't open it again when it ends.
let locks = 0;

const lock = async (): Promise<void> => {
	locks++;
	await api.storage.session.remove('session');
	await api.storage.session.remove('used');
	await api.alarms.clear(ALARM);
	for (const tell of onLock) tell();
};

/** The open vault, or null. Closes it when its time has passed, also if the alarm was late. */
const session = async (): Promise<Session | null> => {
	const { session: found } = await api.storage.session.get('session') as { session?: Session };
	if (!found) return null;
	const { used = 0 } = await api.storage.session.get('used') as { used?: number };
	const idle = Date.now() - used;
	if (idle >= 0 && idle < (await read('settings')).lockMinutes * 60000) return found;
	await lock();
	return null;
};

/** The time goes apart from the secrets, so that writing it never brings them back. */
const stamp = async (): Promise<void> => {
	const used = Date.now();
	await api.storage.session.set({ used });
	await api.alarms.create(ALARM, { when: used + (await read('settings')).lockMinutes * 60000 + 500 });
};

/** Opens the vault with these secrets, unless it was locked after `since`. */
const keep = async (secrets: Record<string, string>, since: number): Promise<void> => {
	if (since != locks) return;
	await api.storage.session.set({ session: { secrets }, used: Date.now() });
	await stamp();
};

/** The person did something, so the time to lock starts again. What sites do doesn't count. */
const touch = async (): Promise<void> => {
	if (await session()) await stamp();
};

const isLocked = async (): Promise<boolean> => await session() == null;

const find = async (pubkey: unknown): Promise<StoredKey> => {
	const key = (await read('keys')).find(k => k.pubkey == pubkey);
	if (!key) throw new Error(t('error.key-missing'));
	return key;
};

/** The secret of a key with the password typed again. The caller wipes it. */
const openWith = async (pubkey: unknown, password: unknown): Promise<Uint8Array> => {
	const { ncryptsec } = await find(pubkey);
	if (!isWhole(ncryptsec)) throw new Error(t('error.key-damaged'));
	const secret = open(ncryptsec, String(password ?? ''));
	if (!secret) throw new Error(t('error.password'));
	return secret;
};

const unlock = async (password: unknown): Promise<void> => {
	const since = locks;
	const keys = await read('keys');
	if (!keys.length) throw new Error(t('error.no-keys'));
	const secrets: Record<string, string> = {};
	// A damaged copy is left out, so it doesn't close the way to the others.
	const whole = keys.filter(key => isWhole(key.ncryptsec));
	for (const key of whole) {
		const secret = open(key.ncryptsec, String(password ?? ''));
		if (!secret) throw new Error(t('error.password'));
		if (getPublicKey(secret) == key.pubkey) secrets[key.pubkey] = bytesToHex(secret);
		secret.fill(0);
	}
	if (!Object.keys(secrets).length) throw new Error(t('error.all-damaged'));
	await keep(secrets, since);
};

/** Runs `use` with the secret of an open vault and wipes that copy afterwards. */
const withSecret = async <T>(pubkey: string, use: (secret: Uint8Array) => T): Promise<T> => {
	const opened = await session();
	if (!opened) throw new Error(t('locked.title'));
	const hex = opened.secrets[pubkey];
	if (!hex) throw new Error(t('error.key-damaged'));
	const secret = hexToBytes(hex);
	try { return use(secret); } finally { secret.fill(0); }
};

/** Each key keeps the color it got, also when another one goes. */
const colored = (keys: StoredKey[]): (StoredKey & { color: number })[] => keys.map((key, i) => ({ ...key, color: key.color ?? i % COLORS }));
const nextColor = (keys: { color: number }[]): number => {
	const used = Array.from({ length: COLORS }, (_, color) => keys.filter(key => key.color == color).length);
	return used.indexOf(Math.min(...used));
};

const cleanName = (value: unknown, fallback: string): string => plain(value, 40).trim() || fallback;

const add = async (secret: Uint8Array, name: unknown, password: unknown, safety: 0 | 1 | 2, backedUp: boolean): Promise<void> => {
	const word = String(password ?? '');
	const since = locks;
	const opened = await session();
	const pubkey = getPublicKey(secret);
	await changeAll(({ keys }) => {
		if (keys.length && !opened) throw new Error(t('error.unlock-first'));
		if (keys.length >= MAX_KEYS) throw new Error(t('error.keys-most', { n: MAX_KEYS }));
		if (keys.some(k => k.pubkey == pubkey)) throw new Error(t('error.key-here'));
		if (!keys.length && word.length < MIN_PASSWORD) throw new Error(t('error.short', { n: MIN_PASSWORD }));
		// One password opens all of them, so a new one has to use the same.
		if (keys.length) {
			const known = open((keys.find(k => isWhole(k.ncryptsec)) || keys[0]).ncryptsec, word);
			if (!known) throw new Error(t('error.password'));
			known.fill(0);
		}
		return { active: pubkey, keys: [...colored(keys), { pubkey, color: nextColor(colored(keys)), name: cleanName(name, t('keys.default-name', { n: keys.length + 1 })), ncryptsec: seal(secret, word, safety), backedUp, createdAt: Date.now() }] };
	});
	// Read again, because another key could have come or gone while this one was encrypted.
	const current = await session();
	if (current || !opened) await keep({ ...current?.secrets, [pubkey]: bytesToHex(secret) }, since);
	secret.fill(0);
};

const create = (name: unknown, password: unknown): Promise<void> => add(generateSecretKey(), name, password, 1, false);

/** An nsec, the same key in hex, or an ncryptsec with the password of that copy. */
const importKey = async (text: unknown, copyPassword: unknown, name: unknown, password: unknown): Promise<void> => {
	const value = String(text ?? '').trim();
	if (value.startsWith('ncryptsec1')) {
		if (costOf(value) > MAX_LOG_N) throw new Error(t('error.copy-memory'));
		const secret = open(value, String(copyPassword ?? ''));
		if (!secret) throw new Error(t('error.copy-password'));
		return add(secret, name, password, 2, true);
	}
	let secret: Uint8Array | null = null;
	try {
		if (/^[0-9a-f]{64}$/i.test(value)) secret = hexToBytes(value.toLowerCase());
		else { const read = decode(value); if (read.type == 'nsec') secret = read.data; }
		// Not every 64 hex characters are a key.
		if (secret) getPublicKey(secret);
	} catch { secret = null; }
	if (!secret) throw new Error(t('error.not-a-key'));
	return add(secret, name, password, 0, false);
};

const edit = (pubkey: unknown, next: (key: StoredKey) => StoredKey): Promise<StoredKey[]> => change('keys', keys => colored(keys).map(k => k.pubkey == pubkey ? next(k) : k));

const rename = async (pubkey: unknown, name: unknown): Promise<void> => {
	await find(pubkey);
	await edit(pubkey, key => ({ ...key, name: cleanName(name, key.name) }));
};

const paint = async (pubkey: unknown, color: unknown): Promise<void> => {
	await find(pubkey);
	if (!Number.isInteger(color) || (color as number) < 0 || (color as number) >= COLORS) throw new Error(t('error'));
	await edit(pubkey, key => ({ ...key, color: color as number }));
};

const markSaved = async (pubkey: unknown): Promise<void> => { await edit(pubkey, key => ({ ...key, backedUp: true })); };

const use = async (pubkey: unknown): Promise<void> => {
	const key = await find(pubkey);
	await change('active', () => key.pubkey);
};

const remove = async (pubkey: unknown): Promise<void> => {
	const since = locks;
	const key = await find(pubkey);
	if (await isLocked()) throw new Error(t('error.unlock-first'));
	const { keys: left = [] } = await changeAll(({ keys, active, grants, sites, log, faces, seen }) => {
		const without = <T,>(all: Record<string, T>, mine: (name: string, value: T) => boolean): Record<string, T> => Object.fromEntries(Object.entries(all).filter(([name, value]) => !mine(name, value)));
		const own = (name: string): boolean => name == key.pubkey;
		const others = colored(keys).filter(k => k.pubkey != key.pubkey);
		return { keys: others, active: active == key.pubkey ? others[0]?.pubkey || '' : active, grants: grants.filter(g => g.pubkey != key.pubkey), sites: without(sites, (_, pubkey) => own(pubkey)), log: without(log, own), faces: without(faces, own), seen: without(seen, own) };
	});
	if (!left.length) { await lock(); return; }
	const { [key.pubkey]: _, ...secrets } = (await session())?.secrets || {};
	if (Object.keys(secrets).length) await keep(secrets, since);
};

const reveal = async (pubkey: unknown, password: unknown): Promise<string> => {
	const secret = await openWith(pubkey, password);
	try { return nsecEncode(secret); } finally { secret.fill(0); }
};

/** A copy with its own password. */
const exportKey = async (pubkey: unknown, password: unknown, filePassword: unknown): Promise<string> => {
	const word = String(filePassword ?? '');
	if (word.length < MIN_PASSWORD) throw new Error(t('error.short-file', { n: MIN_PASSWORD }));
	const secret = await openWith(pubkey, password);
	try { return seal(secret, word, 2); } finally { secret.fill(0); }
};

/** The copy as it is on disk, under the password of the vault. It needs no password, so it can be taken before starting again. */
const sealedCopy = async (pubkey: unknown): Promise<string> => {
	const { ncryptsec } = await find(pubkey);
	if (!isWhole(ncryptsec)) throw new Error(t('error.key-damaged'));
	return ncryptsec;
};

/** Takes every key and permission out of this browser, for whoever forgot the password. The settings stay. */
const erase = async (sure: unknown): Promise<void> => {
	if (sure !== true) throw new Error(t('error.erase'));
	await changeAll(() => ({ keys: [], active: '', grants: [], sites: {}, log: {}, faces: {}, seen: {} }));
	await lock();
};

const state = async (): Promise<AppState> => {
	const opened = await session();
	const [faces, active, seen] = [await read('faces'), await read('active'), await read('seen')];
	return {
		seen: opened && seen[active] || null,
		locked: !opened,
		keys: colored(await read('keys')).map(({ pubkey, name, ncryptsec, backedUp, createdAt, color }) => ({ pubkey, name, backedUp, createdAt, color, picture: opened && (faces[pubkey]?.small || faces[pubkey]?.url) || '', banner: opened && (faces[pubkey]?.wide || faces[pubkey]?.banner) || '', damaged: opened ? !opened.secrets[pubkey] : !isWhole(ncryptsec) })),
		active,
		settings: await read('settings'),
	};
};

export { ALARM, colored, create, erase, exportKey, find, importKey, isLocked, lock, markSaved, onLock, paint, remove, rename, reveal, sealedCopy, session, state, touch, unlock, use, withSecret };
