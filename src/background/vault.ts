/**
 * The keys. On disk each one is an ncryptsec under the password of the vault.
 * In clear they are only in `storage.session`, which stays in memory, is closed
 * to content scripts and goes away with the browser. The password is not kept.
 */
import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { decode, nsecEncode } from 'nostr-tools/nip19';
import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { plain } from '../shared/text';
import type { AppState, StoredKey } from '../shared/types';
import { api } from './api';
import { MAX_LOG_N, MIN_PASSWORD, costOf, open, seal } from './sealed';
import { change, read } from './store';

interface Session { secrets: Record<string, string>; used: number }

const ALARM = 'lock';
const MAX_KEYS = 30;
const WRONG = 'That is not the password.';

const onLock = new Set<() => void>();

const lock = async (): Promise<void> => {
	await api.storage.session.remove('session');
	await api.alarms.clear(ALARM);
	for (const tell of onLock) tell();
};

/** The open vault, or null. Closes it when its time has passed, also if the alarm was late. */
const session = async (): Promise<Session | null> => {
	const { session: found } = await api.storage.session.get('session') as { session?: Session };
	if (!found) return null;
	const idle = Date.now() - found.used;
	if (idle >= 0 && idle < (await read('settings')).lockMinutes * 60000) return found;
	await lock();
	return null;
};

const keep = async (secrets: Record<string, string>): Promise<void> => {
	const used = Date.now();
	await api.storage.session.set({ session: { secrets, used } });
	await api.alarms.create(ALARM, { when: used + (await read('settings')).lockMinutes * 60000 + 500 });
};

/** The person did something, so the time to lock starts again. What sites do doesn't count. */
const touch = async (): Promise<void> => {
	const found = await session();
	if (found) await keep(found.secrets);
};

const isLocked = async (): Promise<boolean> => await session() == null;

const find = async (pubkey: unknown): Promise<StoredKey> => {
	const key = (await read('keys')).find(k => k.pubkey == pubkey);
	if (!key) throw new Error('That key is not in this browser.');
	return key;
};

/** The secret of a key with the password typed again. The caller wipes it. */
const openWith = async (pubkey: unknown, password: unknown): Promise<Uint8Array> => {
	const secret = open((await find(pubkey)).ncryptsec, String(password ?? ''));
	if (!secret) throw new Error(WRONG);
	return secret;
};

const unlock = async (password: unknown): Promise<void> => {
	const keys = await read('keys');
	if (!keys.length) throw new Error('There are no keys yet.');
	const secrets: Record<string, string> = {};
	for (const key of keys) {
		const secret = open(key.ncryptsec, String(password ?? ''));
		if (!secret) throw new Error(WRONG);
		if (getPublicKey(secret) != key.pubkey) throw new Error(`The stored copy of ${key.name} is damaged.`);
		secrets[key.pubkey] = bytesToHex(secret);
		secret.fill(0);
	}
	await keep(secrets);
};

/** Runs `use` with the secret of an open vault and wipes that copy afterwards. */
const withSecret = async <T>(pubkey: string, use: (secret: Uint8Array) => T): Promise<T> => {
	const hex = (await session())?.secrets[pubkey];
	if (!hex) throw new Error('The keys are locked');
	const secret = hexToBytes(hex);
	try { return use(secret); } finally { secret.fill(0); }
};

const cleanName = (value: unknown, fallback: string): string => plain(value, 40).trim() || fallback;

const add = async (secret: Uint8Array, name: unknown, password: unknown, safety: 0 | 1 | 2, backedUp: boolean): Promise<void> => {
	const word = String(password ?? '');
	const opened = await session();
	const pubkey = getPublicKey(secret);
	await change('keys', keys => {
		if (keys.length && !opened) throw new Error('Unlock first.');
		if (keys.length >= MAX_KEYS) throw new Error(`${MAX_KEYS} keys at most.`);
		if (keys.some(k => k.pubkey == pubkey)) throw new Error('That key is already here.');
		if (!keys.length && word.length < MIN_PASSWORD) throw new Error(`Use ${MIN_PASSWORD} characters or more.`);
		// One password opens all of them, so a new one has to use the same.
		if (keys.length) {
			const known = open(keys[0].ncryptsec, word);
			if (!known) throw new Error(WRONG);
			known.fill(0);
		}
		return [...keys, { pubkey, name: cleanName(name, `Key ${keys.length + 1}`), ncryptsec: seal(secret, word, safety), backedUp, createdAt: Date.now() }];
	});
	await change('active', () => pubkey);
	await keep({ ...opened?.secrets, [pubkey]: bytesToHex(secret) });
	secret.fill(0);
};

const create = (name: unknown, password: unknown): Promise<void> => add(generateSecretKey(), name, password, 1, false);

/** An nsec, the same key in hex, or an ncryptsec with the password of that copy. */
const importKey = async (text: unknown, copyPassword: unknown, name: unknown, password: unknown): Promise<void> => {
	const value = String(text ?? '').trim();
	if (value.startsWith('ncryptsec1')) {
		if (costOf(value) > MAX_LOG_N) throw new Error('This copy needs too much memory to open here.');
		const secret = open(value, String(copyPassword ?? ''));
		if (!secret) throw new Error('The password of the copy is another one, or the copy is damaged.');
		return add(secret, name, password, 2, true);
	}
	let secret: Uint8Array | null = null;
	try {
		if (/^[0-9a-f]{64}$/i.test(value)) secret = hexToBytes(value.toLowerCase());
		else { const read = decode(value); if (read.type == 'nsec') secret = read.data; }
		// Not every 64 hex characters are a key.
		if (secret) getPublicKey(secret);
	} catch { secret = null; }
	if (!secret) throw new Error('That is not a private key. It starts with nsec1 or ncryptsec1, or is 64 characters in hex.');
	return add(secret, name, password, 0, false);
};

const edit = (pubkey: unknown, next: (key: StoredKey) => StoredKey): Promise<StoredKey[]> => change('keys', keys => keys.map(k => k.pubkey == pubkey ? next(k) : k));

const rename = async (pubkey: unknown, name: unknown): Promise<void> => {
	await find(pubkey);
	await edit(pubkey, key => ({ ...key, name: cleanName(name, key.name) }));
};

const markSaved = async (pubkey: unknown): Promise<void> => { await edit(pubkey, key => ({ ...key, backedUp: true })); };

const use = async (pubkey: unknown): Promise<void> => {
	const key = await find(pubkey);
	await change('active', () => key.pubkey);
};

const remove = async (pubkey: unknown): Promise<void> => {
	const key = await find(pubkey);
	const opened = await session();
	if (!opened) throw new Error('Unlock first.');
	const left = await change('keys', keys => keys.filter(k => k.pubkey != key.pubkey));
	await change('active', active => active == key.pubkey ? left[0]?.pubkey || '' : active);
	await change('grants', grants => grants.filter(g => g.pubkey != key.pubkey));
	delete opened.secrets[key.pubkey];
	if (left.length) await keep(opened.secrets);
	else await lock();
};

const reveal = async (pubkey: unknown, password: unknown): Promise<string> => {
	const secret = await openWith(pubkey, password);
	try { return nsecEncode(secret); } finally { secret.fill(0); }
};

/** A copy with its own password. */
const exportKey = async (pubkey: unknown, password: unknown, filePassword: unknown): Promise<string> => {
	const word = String(filePassword ?? '');
	if (word.length < MIN_PASSWORD) throw new Error(`Use ${MIN_PASSWORD} characters or more for the file.`);
	const secret = await openWith(pubkey, password);
	try { return seal(secret, word, 2); } finally { secret.fill(0); }
};

const state = async (): Promise<AppState> => ({
	locked: await isLocked(),
	keys: (await read('keys')).map(({ pubkey, name, backedUp, createdAt }) => ({ pubkey, name, backedUp, createdAt })),
	active: await read('active'),
	settings: await read('settings'),
});

export { ALARM, create, exportKey, find, importKey, isLocked, lock, markSaved, onLock, remove, rename, reveal, session, state, touch, unlock, use, withSecret };
