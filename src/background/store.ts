/** What is kept on disk. Keys are only here encrypted. */
import { isRelayUrl, normUrl } from '../shared/lists';
import type { Grant, Place, Settings, StoredKey } from '../shared/types';
import { api } from './api';

interface Stored { keys: StoredKey[]; active: string; grants: Grant[]; settings: Settings; place: Place | null }

const LOCK_MINUTES = [5, 15, 30, 60, 240];
// Only where to start looking. Editable in the settings.
const FIRST_RELAYS = ['wss://relay.nostrcheck.me', 'wss://relay.damus.io', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://purplepag.es'];

const EMPTY: Stored = { keys: [], active: '', grants: [], settings: { lockMinutes: 15, relays: FIRST_RELAYS }, place: null };

const read = async <K extends keyof Stored>(name: K): Promise<Stored[K]> => (await api.storage.local.get(name))[name] as Stored[K] ?? EMPTY[name];

let last: Promise<unknown> = Promise.resolve();

/** One change at a time, so two of them never write over each other. */
const change = <K extends keyof Stored>(name: K, next: (value: Stored[K]) => Stored[K] | Promise<Stored[K]>): Promise<Stored[K]> => {
	const done = last.then(async () => {
		const value = await next(structuredClone(await read(name)));
		await api.storage.local.set({ [name]: value });
		return value;
	});
	last = done.catch(() => undefined);
	return done;
};

/** Several values written in one go, so a browser that dies in the middle never leaves half of them. */
const changeAll = (next: (all: Pick<Stored, 'keys' | 'active' | 'grants'>) => Partial<Stored>): Promise<Partial<Stored>> => {
	const done = last.then(async () => {
		const values = next(structuredClone({ keys: await read('keys'), active: await read('active'), grants: await read('grants') }));
		await api.storage.local.set(values);
		return values;
	});
	last = done.catch(() => undefined);
	return done;
};

/** Kept in memory while the browser is open. The background can be stopped at any moment and forgets its variables. */
const recall = async <T>(name: 'plan' | 'refused' | 'sent'): Promise<T | undefined> => (await api.storage.session.get(name))[name] as T | undefined;
const note = (name: 'plan' | 'refused' | 'sent', value: unknown): Promise<void> => api.storage.session.set({ [name]: value });

const saveSettings = async (lockMinutes: unknown, relays: unknown): Promise<Settings> => {
	if (!LOCK_MINUTES.includes(lockMinutes as number)) throw new Error('Choose one of the times on the list.');
	const urls = Array.isArray(relays) ? [...new Set(relays.filter(isRelayUrl).map(normUrl))] : [];
	if (urls.length < 2) throw new Error('Keep at least two relays, so one can be compared with another.');
	if (urls.length > 12) throw new Error('Twelve relays at most.');
	return change('settings', () => ({ lockMinutes: lockMinutes as number, relays: urls }));
};

export { FIRST_RELAYS, LOCK_MINUTES, change, changeAll, note, read, recall, saveSettings };
