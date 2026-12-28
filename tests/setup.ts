/** A small stand-in for the browser API, and no network at all. */
import { webcrypto } from 'node:crypto';
import { beforeEach } from 'vitest';

const area = () => {
	let data: Record<string, unknown> = {};
	return {
		get: async (name: string) => name in data ? { [name]: structuredClone(data[name]) } : {},
		set: async (next: object) => { data = { ...data, ...structuredClone(next) }; },
		remove: async (name: string) => { delete data[name]; },
		clear: async () => { data = {}; },
	};
};
const event = () => { const all = new Set<unknown>(); return { addListener: (f: unknown) => all.add(f), all }; };

const fake = {
	storage: { local: area(), session: area() },
	alarms: { create: async () => undefined, clear: async () => true, onAlarm: event() },
	windows: { create: async () => ({ id: 1 }), get: async (id: number) => ({ id }), remove: async () => undefined, getAll: async () => [], getLastFocused: async () => ({}), onRemoved: event() },
	runtime: { id: 'own-id', getURL: (path: string) => `chrome-extension://own-id/${path}`, sendMessage: async () => undefined },
};
Object.assign(globalThis, { chrome: fake, WebSocket: undefined, fetch: () => { throw new Error('No network in the tests'); } });
if (!globalThis.crypto) Object.assign(globalThis, { crypto: webcrypto });

beforeEach(async () => { await fake.storage.local.clear(); await fake.storage.session.clear(); });
