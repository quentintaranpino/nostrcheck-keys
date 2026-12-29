import { beforeEach, expect, test } from 'vitest';
import * as history from '../src/background/history';
import * as sites from '../src/background/sites';
import { read, saveSettings } from '../src/background/store';
import * as vault from '../src/background/vault';
import { isGrave } from '../src/shared/diff';
import { DAYS, addEntry, summary, titleOf } from '../src/shared/log';
import type { Call, LogEntry } from '../src/shared/types';

const SITE = 'https://a.example', PASSWORD = 'a password for tests';
const sign = (kind: number, content = '', tags: string[][] = []): Call => ({ method: 'signEvent', event: { kind, content, tags, created_at: 1 } }) as Call;
const entry = (over: Partial<LogEntry> = {}): LogEntry => ({ at: 1000, origin: SITE, what: 'sign', kind: 1, text: '', how: 'asked', times: 1, ...over });

let one = '', two = '';
beforeEach(async () => {
	await vault.create('One', PASSWORD); await vault.create('Two', PASSWORD);
	[one, two] = (await read('keys')).map(key => key.pubkey);
	await vault.use(one);
});

test('what was signed is encrypted on disk and can not be read with the keys locked', async () => {
	await history.record(one, SITE, sign(1, 'hello from the test'), 'asked');
	expect((await history.history(SITE)).map(titleOf)).toEqual(['Note, "hello from the test"']);
	const disk = JSON.stringify(await read('log'));
	expect(disk).not.toContain('hello');
	expect(disk).not.toContain('a.example');
	await vault.lock();
	expect(await history.history(SITE)).toEqual([]);
	await history.record(one, SITE, sign(1, 'while locked'), 'free');
	expect(JSON.stringify(await read('log'))).toBe(disk);
});

test('private messages leave only how many', async () => {
	await history.record(one, SITE, sign(4, 'secret words', [['p', two]]), 'asked');
	await history.record(one, SITE, { method: 'nip44.encrypt', peer: two, text: 'secret words' } as Call, 'asked');
	const all = await history.history();
	expect(JSON.stringify(all)).not.toContain('secret');
	expect(JSON.stringify(all.map(({ pubkey: _, ...rest }) => rest))).not.toContain(two);
});

test('turning it off erases it and keeps no more', async () => {
	await history.record(one, SITE, sign(1, 'x'), 'asked');
	const { relays } = await read('settings');
	await saveSettings({ lockMinutes: 15, relays, history: false });
	expect(await read('log')).toEqual({});
	await history.record(one, SITE, sign(1, 'y'), 'asked');
	expect(await read('log')).toEqual({});
});

test('what is old goes away, and the same again only counts', () => {
	const again = addEntry([entry({ kind: 7 })], entry({ kind: 7, at: 1010 }));
	expect(again).toMatchObject([{ times: 2, at: 1010 }]);
	expect(addEntry(again, entry({ kind: 7, at: 1010 + DAYS * 86400 + 1 }))).toHaveLength(1);
	expect(addEntry([entry({ text: 'a' })], entry({ text: 'a' }))).toHaveLength(2);
	expect(addEntry([entry({ kind: 7, how: 'no' })], entry({ kind: 7 }))).toHaveLength(2);
});

test('a day in words', () => {
	expect(summary([entry(), entry({ kind: 4 }), entry({ kind: 1059, times: 2 }), entry({ kind: 7, how: 'no' }), entry({ kind: 3 }), entry({ what: 'key', kind: -1 })])).toBe('3 private messages, 1 note, 1 other');
	expect(titleOf(entry({ kind: 3, diff: [40, 1200, 0] }))).toBe('Follow list, 40 fewer, 1,200 more');
});

test('a key for one site only, and the main one if it is removed', async () => {
	expect(await sites.keyFor(SITE)).toBe(one);
	await sites.choose(`${SITE}/path?x=1`, two);
	expect([await sites.keyFor(SITE), await sites.keyFor('https://b.example')]).toEqual([two, one]);
	expect(await sites.view(SITE)).toMatchObject({ origin: SITE, pubkey: two, chosen: true, knows: false });
	await vault.remove(two);
	expect(await sites.keyFor(SITE)).toBe(one);
	await expect(sites.choose(SITE, two)).rejects.toThrow('not in this browser');
	await expect(sites.choose('chrome://settings', one)).rejects.toThrow('not a site');
});

test('forgetting a site takes back everything of it and nothing of the others', async () => {
	const { allow } = await import('../src/background/grants');
	for (const origin of [SITE, 'https://b.example']) {
		await allow(origin, one, { method: 'getPublicKey' }, 3600);
		await history.record(one, origin, sign(1, 'x'), 'asked');
	}
	await sites.choose(SITE, two);
	expect((await sites.all()).map(row => row.origin)).toEqual([SITE, 'https://b.example']);
	await sites.forget(SITE);
	expect((await sites.all()).map(row => row.origin)).toEqual(['https://b.example']);
	expect(await history.history(SITE)).toEqual([]);
	expect(await history.history('https://b.example')).toHaveLength(1);
});

test('grave is losing most of a list, not one person', () => {
	const diff = (before: number, after: number, removed: number, hidden = '') => ({ before, after, removed, hidden }) as never;
	expect([isGrave(3, diff(40, 0, 40)), isGrave(3, diff(40, 20, 20)), isGrave(10002, diff(1, 0, 1))]).toEqual([true, true, true]);
	expect([isGrave(3, diff(400, 399, 1)), isGrave(10002, diff(4, 1, 3)), isGrave(3, diff(40, 50, 0))]).toEqual([false, false, false]);
	expect([isGrave(10000, diff(5, 5, 0, 'removed')), isGrave(3, diff(5, 5, 0, 'removed'))]).toEqual([true, false]);
});

test('the sites that can do more go first, and then the ones used more', async () => {
	const at = (name: string): string => `https://${name}.example`;
	for (const name of ['few', 'lots', 'lots', 'lots', 'one', 'all']) await history.record(one, at(name), sign(1, name), 'asked');
	const { change } = await import('../src/background/store');
	const now = Math.floor(Date.now() / 1000);
	await change('grants', () => [{ origin: at('one'), pubkey: one, what: 'kind:1', given: now, expires: now + 3600 }, { origin: at('all'), pubkey: one, what: 'all', given: now, expires: now + 3600 }]);
	expect((await sites.all()).map(row => [row.origin, row.uses])).toEqual([[at('all'), 1], [at('one'), 1], [at('lots'), 3], [at('few'), 1]]);
});
