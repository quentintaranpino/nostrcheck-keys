import { expect, test, vi } from 'vitest';
import { allow, canRemember, isAllowed, list, revoke } from '../src/background/grants';
import type { Call } from '../src/shared/types';

const A = 'a'.repeat(64), B = 'b'.repeat(64);
const SITE = 'https://notes.example.org';
const sign = (kind: number, created_at = Math.floor(Date.now() / 1000)): Call => ({ method: 'signEvent', pubkey: '', event: { kind, tags: [], content: '', created_at } });
const decrypt: Call = { method: 'nip44.decrypt', peer: A, text: 'x' };

test('only low risk kinds can be remembered', async () => {
	for (const kind of [1, 6, 7, 16, 1111]) expect(canRemember(sign(kind), SITE)).toBe(true);
	for (const kind of [0, 3, 4, 5, 10002, 10050, 10063, 24242, 27235, 30023, 31234, 65000]) {
		expect(canRemember(sign(kind), SITE)).toBe(false);
		await allow(SITE, A, sign(kind), 3600);
		expect(await isAllowed(SITE, A, sign(kind))).toBe(false);
	}
	expect(await list()).toEqual([]);
});

test('for one site, one key and one kind', async () => {
	await allow(SITE, A, sign(1), 3600);
	expect(await isAllowed(SITE, A, sign(1))).toBe(true);
	expect(await isAllowed(SITE, B, sign(1))).toBe(false);
	expect(await isAllowed(SITE, A, sign(7))).toBe(false);
	expect(await isAllowed(SITE, A, { method: 'getPublicKey' })).toBe(false);
	for (const other of ['http://notes.example.org', 'https://notes.example.org:8443', 'https://example.org', '']) expect(await isAllowed(other, A, sign(1))).toBe(false);
	expect(await isAllowed(SITE, A, sign(1, 4000000000))).toBe(false);
});

test('it ends, and the time is one of the list', async () => {
	await allow(SITE, A, sign(1), 999999999);
	await allow(SITE, A, sign(1), 0);
	expect(await list()).toEqual([]);
	await allow(SITE, A, { method: 'getPublicKey' }, 3600);
	expect(await isAllowed(SITE, A, { method: 'getRelays' })).toBe(true);
	vi.useFakeTimers({ now: Date.now() + 3601000, toFake: ['Date'] });
	expect(await isAllowed(SITE, A, { method: 'getPublicKey' })).toBe(false);
	vi.useRealTimers();
});

test('revoked one by one or the whole site', async () => {
	await allow(SITE, A, sign(1), 3600);
	await allow(SITE, A, sign(7), 3600);
	await allow(SITE, B, sign(1), 3600);
	await revoke(SITE, A, 'kind:1');
	expect((await list()).map(g => `${g.pubkey[0]} ${g.what}`)).toEqual(['a kind:7', 'b kind:1']);
	await revoke(SITE);
	expect(await list()).toEqual([]);
});

test('nothing is remembered without a secure connection', async () => {
	await allow('http://notes.example.org', A, sign(1), 3600);
	await allow('http://localhost.example.org', A, sign(1), 3600);
	expect(await list()).toEqual([]);
	await allow('http://localhost:3000', A, sign(1), 3600);
	expect(await isAllowed('http://localhost:3000', A, sign(1))).toBe(true);
});

test('a clock set back does not make a permission last longer', async () => {
	await allow(SITE, A, { method: 'getPublicKey' }, 3600);
	vi.useFakeTimers({ now: Date.now() - 10 * 86400000, toFake: ['Date'] });
	expect(await isAllowed(SITE, A, { method: 'getPublicKey' })).toBe(false);
	vi.useRealTimers();
	// One from before the date it was given was kept.
	await chrome.storage.local.set({ grants: [{ origin: SITE, pubkey: A, what: 'key', expires: Math.floor(Date.now() / 1000) + 200 * 86400 }] });
	expect(await isAllowed(SITE, A, { method: 'getPublicKey' })).toBe(false);
});

test('a sign in is remembered only for the site itself, and never to delete files', async () => {
	const event = (kind: number, tags: string[][]) => ({ method: 'signEvent', event: { ...(sign(kind) as { event: object }).event, tags } }) as never;
	const own = event(27235, [['u', `${SITE}/api/login`], ['method', 'POST']]);
	await allow(SITE, A, own, 7 * 86400);
	expect(await isAllowed(SITE, A, own)).toBe(true);
	for (const tags of [[['u', 'https://other.example/api']], [['u', SITE], ['u', 'https://other.example']], [['u', `${SITE}.evil.example/`]], []]) expect(await isAllowed(SITE, A, event(27235, tags))).toBe(false);
	await allow(SITE, A, event(24242, [['t', 'upload']]), 3600);
	expect(await isAllowed(SITE, A, event(24242, [['t', 'upload']]))).toBe(true);
	for (const tags of [[['t', 'delete']], [['t', 'upload'], ['t', 'delete']], []]) expect(await isAllowed(SITE, A, event(24242, tags))).toBe(false);
});

test('the index of Hashtree can be remembered, and no other name', async () => {
	const index = (...tags: string[][]) => ({ method: 'signEvent', event: { ...(sign(30064) as { event: object }).event, tags } }) as never;
	await allow(SITE, A, index(['d', 'my-code']), 3600);
	expect(await list()).toEqual([]);
	await allow(SITE, A, index(['d', 'nostr-event-index']), 3600);
	expect(await isAllowed(SITE, A, index(['d', 'nostr-event-index'], ['l', 'hashtree']))).toBe(true);
	for (const tags of [[['d', 'my-code']], [['d', 'nostr-event-index'], ['d', 'my-code']], []]) expect(await isAllowed(SITE, A, index(...tags))).toBe(false);
});

test('the general one covers what an app does all day and nothing that replaces or deletes', async () => {
	await allow(SITE, A, sign(7), 3600);
	await allow(SITE, A, decrypt, 7 * 86400, true);
	expect((await list()).map(g => g.what)).toEqual(['all']);
	for (const kind of [1, 4, 7, 1059, 9734, 22242, 30078, 65000]) expect(await isAllowed(SITE, A, sign(kind)), String(kind)).toBe(true);
	for (const kind of [0, 3, 5, 62, 9005, 10002, 10063, 23194, 24133, 24242, 27235, 30000, 30023]) expect(await isAllowed(SITE, A, sign(kind)), String(kind)).toBe(false);
	expect(await isAllowed(SITE, A, decrypt)).toBe(true);
	expect(await isAllowed(SITE, B, decrypt)).toBe(false);
	expect(await isAllowed('https://other.example', A, decrypt)).toBe(false);
	expect(await isAllowed(SITE, A, sign(1, 4000000000))).toBe(false);
	await revoke(SITE, A, 'all');
	await allow(SITE, A, sign(3), 3600, true);
	expect(await list()).toEqual([]);
});
