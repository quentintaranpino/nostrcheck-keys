/** What is kept on disk. Keys are only here encrypted. */
import { isLanguage, setLanguage, t } from '../shared/i18n';
import { isRelayUrl, normUrl } from '../shared/lists';
import type { Face, Grant, Place, Seen, Settings, StoredKey } from '../shared/types';
import { api } from './api';

interface Stored { keys: StoredKey[]; active: string; grants: Grant[]; settings: Settings; place: Place | null; sites: Record<string, string>; log: Record<string, string>; faces: Record<string, Face>; seen: Record<string, Seen> }

const LOCK_MINUTES = [5, 15, 30, 60, 240];
// Only where to start looking. Editable in the settings.
const FIRST_RELAYS = ['wss://relay.nostrcheck.me', 'wss://relay.damus.io', 'wss://relay.primal.net', 'wss://nos.lol', 'wss://purplepag.es'];

const EMPTY: Stored = { keys: [], active: '', grants: [], settings: { lockMinutes: 15, relays: FIRST_RELAYS, ask: 'popup', history: true, language: '' }, place: null, sites: {}, log: {}, faces: {}, seen: {} };

const read = async <K extends keyof Stored>(name: K): Promise<Stored[K]> => {
	const value = (await api.storage.local.get(name))[name] as Stored[K] | undefined;
	// Settings saved by an older version don't have the new ones.
	return name == 'settings' ? { ...EMPTY.settings, ...value as Settings | undefined } as Stored[K] : value ?? EMPTY[name];
};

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
const changeAll = (next: (all: Pick<Stored, 'keys' | 'active' | 'grants' | 'sites' | 'log' | 'faces' | 'seen'>) => Partial<Stored>): Promise<Partial<Stored>> => {
	const done = last.then(async () => {
		const values = next(structuredClone({ keys: await read('keys'), active: await read('active'), grants: await read('grants'), sites: await read('sites'), log: await read('log'), faces: await read('faces'), seen: await read('seen') }));
		await api.storage.local.set(values);
		return values;
	});
	last = done.catch(() => undefined);
	return done;
};

/** Kept in memory while the browser is open. The background can be stopped at any moment and forgets its variables. */
const recall = async <T>(name: 'plan' | 'refused' | 'sent' | 'silent'): Promise<T | undefined> => (await api.storage.session.get(name))[name] as T | undefined;
const note = (name: 'plan' | 'refused' | 'sent' | 'silent', value: unknown): Promise<void> => api.storage.session.set({ [name]: value });

const saveSettings = async ({ lockMinutes, relays, ask, history, language }: Record<string, unknown>): Promise<Settings> => {
	if (!LOCK_MINUTES.includes(lockMinutes as number)) throw new Error(t('error.time'));
	const urls = Array.isArray(relays) ? [...new Set(relays.filter(isRelayUrl).map(normUrl))] : [];
	if (urls.length < 2) throw new Error(t('error.two-relays'));
	if (urls.length > 12) throw new Error(t('error.twelve-relays'));
	if (history === false) await change('log', () => ({}));
	return change('settings', () => ({ lockMinutes: lockMinutes as number, relays: urls, ask: ask == 'window' ? 'window' : 'popup', history: history !== false, language: isLanguage(language) ? language : '' }));
};

/** The background can wake up at any moment, so what writes for the person asks for this first. */
const loadLanguage = async (): Promise<string> => setLanguage((await read('settings')).language);

export { FIRST_RELAYS, LOCK_MINUTES, change, changeAll, loadLanguage, note, read, recall, saveSettings };
