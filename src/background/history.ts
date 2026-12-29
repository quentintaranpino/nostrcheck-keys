/**
 * What each key signed, kept for a month. The list of a key is one block encrypted
 * with a key that comes from its private one, so with the keys locked nothing can
 * be read, and only its size is seen on disk.
 */
import { addEntry, entryOf, recent } from '../shared/log';
import type { Call, Compare, LogEntry, SignedEntry } from '../shared/types';
import { now } from './api';
import { change, read } from './store';
import { isLocked, withSecret } from './vault';

const LABEL = new TextEncoder().encode('nostrcheck keys history');
const IV = 12;

const keyOf = async (pubkey: string): Promise<CryptoKey> => {
	// The browser takes its own copy before this one is wiped.
	const base = await withSecret(pubkey, secret => crypto.subtle.importKey('raw', secret as BufferSource, 'HKDF', false, ['deriveKey']));
	return crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: LABEL }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
};

const toText = (bytes: Uint8Array): string => { let text = ''; for (const byte of bytes) text += String.fromCharCode(byte); return btoa(text); };
const toBytes = (text: string): Uint8Array<ArrayBuffer> => Uint8Array.from(atob(text), char => char.charCodeAt(0));

const open = async (key: CryptoKey, sealed: string | undefined): Promise<LogEntry[]> => {
	if (!sealed) return [];
	try {
		const bytes = toBytes(sealed);
		return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, IV) }, key, bytes.slice(IV))));
	} catch { return []; }
};

const seal = async (key: CryptoKey, entries: LogEntry[]): Promise<string> => {
	const iv = crypto.getRandomValues(new Uint8Array(IV));
	const hidden = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(entries))));
	return toText(new Uint8Array([...iv, ...hidden]));
};

/** Never in the way of a signature. If it can't be written, it is not. */
const record = async (pubkey: string, origin: string, call: Call, how: LogEntry['how'], compare: Compare | null = null): Promise<void> => {
	try {
		if (!(await read('settings')).history) return;
		const entry = entryOf(origin, call, how, compare, now());
		const key = await keyOf(pubkey);
		await change('log', async log => ({ ...log, [pubkey]: await seal(key, addEntry(await open(key, log[pubkey]), entry)) }));
	} catch { /* locked, or a damaged key */ }
};

/** Newest first, of all the keys. */
const history = async (origin?: string): Promise<SignedEntry[]> => {
	if (await isLocked()) return [];
	const log = await read('log');
	const lists = await Promise.all(Object.keys(log).map(async pubkey => {
		try { return recent(await open(await keyOf(pubkey), log[pubkey]), now()).map(entry => ({ ...entry, pubkey })); } catch { return []; }
	}));
	return lists.flat().filter(entry => !origin || entry.origin == origin).sort((a, b) => b.at - a.at);
};

const forgetOrigin = async (origin: string): Promise<void> => {
	for (const pubkey of Object.keys(await read('log'))) {
		const key = await keyOf(pubkey).catch(() => null);
		if (key) await change('log', async log => ({ ...log, [pubkey]: await seal(key, (await open(key, log[pubkey])).filter(entry => entry.origin != origin)) }));
	}
};

export { forgetOrigin, history, record };
