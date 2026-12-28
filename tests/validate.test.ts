import { describe as group, expect, test } from 'vitest';
import { describe } from '../src/shared/describe';
import { plain } from '../src/shared/text';
import { MAX_EVENT, checkCall, checkEvent, isOwnPage, siteOrigin } from '../src/shared/validate';

const KEY = 'a'.repeat(64);
const NOW = 1800000000;

group('what a page asks for', () => {
	test('only the NIP-07 methods', () => {
		for (const method of ['getPublicKey', 'getRelays']) expect(checkCall(method, [], NOW)).toEqual({ call: { method } });
		for (const method of ['unlock', 'key.reveal', 'key.export', 'settings', 'state', '__proto__', 'constructor', '', null, 7]) expect(checkCall(method, [], NOW)).toEqual({ error: 'Unknown method' });
	});
	test('an event keeps the known fields only', () => {
		const event = { kind: 1, content: 'hi', tags: [['t', 'x']], created_at: 5, id: 'x', sig: 'y', extra: 1 };
		expect(checkEvent(event, NOW)).toEqual({ kind: 1, content: 'hi', tags: [['t', 'x']], created_at: 5 });
		expect(checkEvent({ kind: 1 }, NOW)).toEqual({ kind: 1, content: '', tags: [], created_at: NOW });
	});
	test('events with a wrong shape or size', () => {
		for (const bad of [null, 'x', [], {}, { kind: '1' }, { kind: -1 }, { kind: 1.5 }, { kind: 70000 }, { kind: 1, content: 5 }, { kind: 1, tags: 'x' }, { kind: 1, tags: [[1]] }, { kind: 1, tags: ['x'] }, { kind: 1, created_at: 'now' }, { kind: 1, created_at: 1.5 }]) expect(checkEvent(bad, NOW)).toBeNull();
		expect(checkEvent({ kind: 1, content: 'x'.repeat(MAX_EVENT + 1) }, NOW)).toBeNull();
		expect(checkEvent({ kind: 1, tags: Array(20001).fill(['t']) }, NOW)).toBeNull();
		expect(checkEvent({ kind: 1, tags: [['t', 'x'.repeat(MAX_EVENT)]] }, NOW)).toBeNull();
	});
	test('encryption needs a public key and a text', () => {
		expect(checkCall('nip44.encrypt', [KEY, 'hi'], NOW)).toEqual({ call: { method: 'nip44.encrypt', peer: KEY, text: 'hi' } });
		expect(checkCall('nip44.encrypt', ['npub1x', 'hi'], NOW)).toHaveProperty('error');
		expect(checkCall('nip04.decrypt', [KEY, { a: 1 }], NOW)).toHaveProperty('error');
	});
});

group('who sends a message', () => {
	const page = { id: 'own', url: 'https://a.example/x', origin: 'https://a.example', frameId: 0, tab: {} };
	const base = 'chrome-extension://own/';
	test('the origin is the one the browser gives', () => {
		expect(siteOrigin(page, 'own')).toBe('https://a.example');
		expect(siteOrigin({ ...page, origin: undefined }, 'own')).toBe('https://a.example');
		expect(siteOrigin({ ...page, frameId: 3 }, 'own')).toBe('');
		expect(siteOrigin({ ...page, id: 'other' }, 'own')).toBe('');
		expect(siteOrigin({ ...page, tab: undefined }, 'own')).toBe('');
		expect(siteOrigin({ ...page, origin: 'null' }, 'own')).toBe('');
		expect(siteOrigin({ ...page, origin: 'chrome-extension://own' }, 'own')).toBe('');
		expect(siteOrigin(undefined, 'own')).toBe('');
	});
	test('internal messages only from own pages', () => {
		expect(isOwnPage({ id: 'own', url: `${base}popup.html`, origin: 'chrome-extension://own' }, 'own', base)).toBe(true);
		expect(isOwnPage(page, 'own', base)).toBe(false);
		expect(isOwnPage({ id: 'own', url: `https://a.example/${base}` }, 'own', base)).toBe(false);
		expect(isOwnPage({ id: 'own', url: `${base}popup.html`, origin: 'https://a.example' }, 'own', base)).toBe(false);
		expect(isOwnPage({ id: 'other', url: `${base}popup.html` }, 'own', base)).toBe(false);
	});
});

group('what the window says', () => {
	const auth = (u: string) => describe({ method: 'signEvent', pubkey: '', event: { kind: 27235, tags: [['u', u], ['method', 'POST']], content: '', created_at: NOW } }, 'https://a.example', NOW);
	test('NIP-98 shows the address and warns about another host', () => {
		expect(auth('https://a.example/api').warnings).toEqual([]);
		expect(auth('https://a.example/api').facts[0]).toEqual(['Address', 'https://a.example/api']);
		expect(auth('https://b.example/api').warnings[0]).toContain('b.example');
		expect(auth('https://a.example@b.example/').warnings[0]).toContain('b.example');
		expect(auth('nothing').warnings).toHaveLength(1);
	});
	test('unknown kinds say so', () => {
		expect(describe({ method: 'signEvent', pubkey: '', event: { kind: 7777, tags: [], content: '', created_at: NOW } }, 'https://a.example', NOW).title).toContain('does not know');
	});
	test('direction marks do not reach the screen', () => {
		expect(plain('pay \u202Eevil')).toBe('pay \uFFFDevil');
	});
});
