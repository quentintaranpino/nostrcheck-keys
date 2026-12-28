import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { describe, expect, test } from 'vitest';
import { isSure, pickNewest } from '../src/background/relays';
import { compareEvents, isSame } from '../src/shared/diff';
import { isPublic, nextInbox, nextRelayList, nextServers, readProfile, readRelays, readServers, typedUrl } from '../src/shared/lists';
import type { NostrEvent } from '../src/shared/types';

const event = (kind: number, tags: string[][], content = ''): NostrEvent => ({ id: '', pubkey: '', sig: '', created_at: 1, kind, tags, content });
const key = (n: number): string => n.toString(16).padStart(64, '0');

describe('what changes', () => {
	test('a relay list that shrinks', () => {
		const diff = compareEvents(10002, event(10002, [['r', 'wss://a.example'], ['r', 'wss://b.example/'], ['r', 'wss://c.example', 'read']]), event(10002, [['r', 'wss://b.example'], ['r', 'wss://c.example'], ['r', 'wss://d.example']]));
		expect(diff).toMatchObject({ kept: 1, added: 1, removed: 1, changed: 1, before: 3, after: 3 });
		expect(diff.items.map(i => i.sign + i.label)).toEqual(['-wss://a.example', '~wss://c.example', '+wss://d.example']);
		expect(diff.items[1].detail).toBe('read only → read and write');
		expect(diff.warning).toContain('removes 1 relay.');
	});
	test('a follow list replaced by a short one says it first', () => {
		const people = Array.from({ length: 200 }, (_, i) => ['p', key(i)]);
		const diff = compareEvents(3, event(3, people), event(3, [people[0], ['p', key(999)]]));
		expect(diff).toMatchObject({ removed: 199, added: 1, more: 170 });
		expect(diff.items.every(i => i.sign == '-')).toBe(true);
		expect(diff.warning).toBe('This removes 199 of the 200 entries in your follow list.');
	});
	test('an emptied list and a lost private part', () => {
		expect(compareEvents(10063, event(10063, [['server', 'https://a.example']]), event(10063, [])).warning).toContain('empties');
		expect(compareEvents(10000, event(10000, [['p', key(1)]], 'secret'), event(10000, [['p', key(1)]])).warning).toContain('private part');
		expect(compareEvents(10000, event(10000, [], 'secret'), event(10000, [], 'other')).hidden).toBe('changed');
	});
	test('profile fields', () => {
		const diff = compareEvents(0, event(0, [], '{"name":"Ada","nip05":"ada@a.example","about":"x"}'), event(0, [], '{"name":"Ada L","about":"x"}'));
		expect(diff).toMatchObject({ removed: 1, changed: 1, kept: 1, added: 0 });
		expect(diff.items[0]).toMatchObject({ sign: '-', label: 'nip05', detail: 'ada@a.example' });
		expect(compareEvents(0, event(0, [], '{"name":"Ada"}'), event(0, [], 'not json')).warning).toContain('empties');
	});
	test('the first one, and the same one', () => {
		expect(compareEvents(10002, undefined, event(10002, [['r', 'wss://a.example']]))).toMatchObject({ added: 1, removed: 0, warning: '' });
		expect(isSame(compareEvents(10002, event(10002, [['r', 'wss://a.example']]), event(10002, [['r', 'wss://a.example']])))).toBe(true);
	});
});

describe('editing keeps the rest', () => {
	const before = event(10002, [['r', 'wss://a.example'], ['r', 'wss://b.example', 'write'], ['alt', 'my relays'], ['r', 'not a relay']], 'x');
	test('relays', () => {
		const relays = readRelays(before, event(10050, [['relay', 'wss://c.example/']]));
		expect(relays).toEqual([{ url: 'wss://a.example', read: true, write: true, inbox: false }, { url: 'wss://b.example', read: false, write: true, inbox: false }, { url: 'wss://c.example', read: false, write: false, inbox: true }]);
		expect(nextRelayList(before, relays)).toEqual({ tags: before.tags, content: 'x' });
		expect(nextInbox(undefined, relays).tags).toEqual([['relay', 'wss://c.example']]);
	});
	test('file servers', () => {
		const list = event(10063, [['server', 'https://a.example', 'note'], ['server', 'https://b.example'], ['x', 'y']]);
		expect(nextServers(list, ['https://b.example', 'https://a.example', 'https://c.example']).tags).toEqual([['server', 'https://b.example'], ['server', 'https://a.example', 'note'], ['server', 'https://c.example'], ['x', 'y']]);
		expect(readServers(list)).toHaveLength(2);
	});
	test('what is typed', () => {
		expect(typedUrl('relay.example.com/', 'wss')).toBe('wss://relay.example.com');
		expect(typedUrl('https://files.example.com/path', 'https')).toBe('https://files.example.com');
		for (const bad of ['https://a.example', 'javascript:alert(1)', 'a b', '', 'wss://user:pass@a.example']) expect(typedUrl(bad, 'wss')).toBe('');
		expect(['wss://a.example.com', 'ws://localhost:1', 'wss://192.168.1.2', 'wss://umbrel.local'].map(isPublic)).toEqual([true, false, false, false]);
	});
});

describe('the current copy', () => {
	const secret = generateSecretKey(), author = getPublicKey(secret);
	const signed = (created_at: number, tags: string[][], kind = 10002): NostrEvent => finalizeEvent({ kind, tags, content: '', created_at }, secret);
	test('the newest one with a valid signature, by the right key', () => {
		const good = signed(100, [['r', 'wss://a.example']]), old = signed(50, []);
		const forged = { ...signed(200, []), tags: [['r', 'wss://evil.example']] };
		const other = finalizeEvent({ kind: 10002, tags: [], content: '', created_at: 300 }, generateSecretKey());
		expect(pickNewest([old, forged, other, good, null, 'x', {}], [10002], author).get(10002)?.id).toBe(good.id);
	});
	test('a named list only matches its name', () => {
		const mine = signed(100, [['d', 'friends']], 30000);
		expect(pickNewest([mine], [30000], author, 'friends').size).toBe(1);
		expect(pickNewest([mine], [30000], author, 'work').size).toBe(0);
	});
	test('when it is sure', () => {
		const usual = ['a', 'b', 'c', 'd'], found = new Map([[10002, signed(1, [])]]), none = new Map<number, NostrEvent>();
		expect(isSure([10002], found, usual, [], ['a', 'b'])).toBe(true);
		expect(isSure([10002], found, usual, [], ['a'])).toBe(false);
		expect(isSure([10002], none, usual, [], ['a', 'b'])).toBe(false);
		expect(isSure([10002], none, usual, [], ['a', 'b', 'c'])).toBe(true);
		expect(isSure([10063], none, usual, ['x', 'y'], ['a', 'b', 'c'])).toBe(false);
		expect(isSure([10063], none, usual, ['x', 'y'], ['a', 'b', 'c', 'x'])).toBe(true);
	});
});

test('the picture of a profile only from a public https address', () => {
	const picture = (url: unknown): string => readProfile({ content: JSON.stringify({ picture: url }) } as NostrEvent).picture;
	expect(picture('https://files.example.com/a.png')).toBe('https://files.example.com/a.png');
	for (const url of ['http://files.example.com/a.png', 'https://localhost/a.png', 'https://192.168.1.1/a.png', 'data:image/png;base64,AA', 'javascript:1', 'a.png', 5, null]) expect(picture(url)).toBe('');
});
