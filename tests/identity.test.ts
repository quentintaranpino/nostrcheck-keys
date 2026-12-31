import { finalizeEvent, getPublicKey } from 'nostr-tools/pure';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { FIRST_RELAYS, read } from '../src/background/store';
import * as vault from '../src/background/vault';
import type { NostrEvent } from '../src/shared/types';

const DEAD = ['wss://dead-one.example', 'wss://dead-two.example'];
let store: NostrEvent[] = [];
let down = new Set<string>();

/** A relay that has `store`, or that doesn't answer. */
class Relay {
	listeners: Record<string, ((event: object) => void)[]> = {};
	constructor(public url: string) { queueMicrotask(() => this.fire(down.has(url) ? 'error' : 'open')); }
	addEventListener(name: string, run: (event: object) => void): void { (this.listeners[name] ??= []).push(run); }
	fire(name: string, event: object = {}): void { this.listeners[name]?.forEach(run => run(event)); }
	say(data: unknown): void { this.fire('message', { data: JSON.stringify(data) }); }
	send(text: string): void {
		const [what, id, filter] = JSON.parse(text);
		if (what == 'EVENT') { store.push(id); this.say(['OK', id.id, true, '']); return; }
		for (const event of store.filter(e => (!filter.kinds || filter.kinds.includes(e.kind)) && e.created_at <= (filter.until ?? Infinity))) this.say(['EVENT', id, event]);
		this.say(['EOSE', id]);
	}
	close(): void { /* nothing to close */ }
}

let identity: typeof import('../src/background/identity');
const sign = (kind: number, tags: string[][], created_at = 1000): Promise<NostrEvent> => read('active').then(pubkey => vault.withSecret(pubkey, secret => ({ ...finalizeEvent({ kind, tags, content: '', created_at }, secret), pubkey: getPublicKey(secret) })));
beforeEach(async () => {
	vi.stubGlobal('WebSocket', Relay);
	vi.resetModules();
	identity = await import('../src/background/identity');
	store = [];
	down = new Set(DEAD);
	await vault.create('Test', 'a password for tests');
});
afterEach(() => { vi.unstubAllGlobals(); });

test('dead relays can be taken off, once the person accepts it', async () => {
	store = [await sign(10002, DEAD.map(url => ['r', url]))];
	const { trust, quiet, relays, versions } = await identity.load();
	expect(trust.relays).toBe('partly');
	expect(quiet).toEqual(DEAD);
	const input = { relays: [...relays.slice(1), { url: 'wss://new.example.com', read: true, write: true, inbox: false }], versions };
	await expect(identity.review('relays', input)).rejects.toThrow('Not enough relays answered');
	const { token, parts, heard } = await identity.review('relays', { ...input, accepted: true });
	expect(parts[0].diff).toMatchObject({ removed: 1, added: 1 });
	expect(heard).toMatchObject({ ownAnswered: 0, ownAsked: 2, weak: true });
	expect((await identity.publishPlan(token))[0].accepted).toBeGreaterThan(0);
});

test('when the starting relays are silent too, nothing is accepted', async () => {
	down = new Set([...DEAD, ...FIRST_RELAYS]);
	expect((await identity.load()).trust).toEqual({ relays: 'no', servers: 'no' });
	await expect(identity.review('servers', { servers: ['https://a.example.com'], versions: {}, accepted: true })).rejects.toThrow('Not enough');
});

test('the review is still there after the background was stopped, and works once', async () => {
	const { token } = await identity.review('servers', { servers: ['https://a.example.com'], versions: {} });
	vi.resetModules();
	const again = await import('../src/background/identity');
	expect(await again.publishPlan(token)).toMatchObject([{ kind: 10063 }]);
	await expect(again.publishPlan(token)).rejects.toThrow('Too much time');
	// Published a moment ago, so it counts although no relay gives it yet.
	store = [];
	expect((await again.load()).servers).toEqual(['https://a.example.com']);
});

test('after a copy dated in the future comes one dated just after it', async () => {
	const later = Math.floor(Date.now() / 1000) + 86400;
	store = [await sign(10063, [['server', 'https://a.example.com']], later)];
	const { servers, versions } = await identity.load();
	expect(servers).toEqual(['https://a.example.com']);
	const { token, parts } = await identity.review('servers', { servers: ['https://b.example.com', ...servers], versions });
	expect(parts[0].ahead).toBe(true);
	await identity.publishPlan(token);
	expect(store.slice(-1)[0].created_at).toBe(later + 1);
});

test('what was read last stays after locking, and goes with the key', async () => {
	store = [await sign(10002, [['r', 'wss://one.example']])];
	await identity.load();
	await vault.lock();
	expect((await vault.state()).seen).toBeNull();
	await vault.unlock('a password for tests');
	expect((await vault.state()).seen?.identity.relays).toHaveLength(1);
	await vault.remove(await read('active'));
	expect(await read('seen')).toEqual({});
});

test('a key made today can start its lists with two relays down, and one that was known before can not', async () => {
	down = new Set(FIRST_RELAYS.slice(0, 2));
	expect((await identity.load()).trust).toEqual({ relays: 'sure', servers: 'sure' });
	store = [await sign(1, [])];
	expect((await identity.load()).trust).toEqual({ relays: 'no', servers: 'no' });
	store = [await sign(0, [], Math.floor(Date.now() / 1000) - 60)];
	expect((await identity.load()).trust).toEqual({ relays: 'sure', servers: 'sure' });
	down = new Set(FIRST_RELAYS.slice(0, 3));
	expect((await identity.load()).trust.relays).toBe('no');
});
