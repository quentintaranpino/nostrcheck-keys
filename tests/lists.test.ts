import { finalizeEvent, generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { describe, expect, test } from 'vitest';
import { isSure, pickNewest, trustOf } from '../src/background/relays';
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
	test('another order of file servers is a change, and says where uploads go', () => {
		const list = (...hosts: string[]) => event(10063, hosts.map(host => ['server', `https://${host}.example`]));
		const diff = compareEvents(10063, list('a', 'b', 'c'), list('b', 'a', 'c'));
		expect(isSame(diff)).toBe(false);
		expect(diff.warning).toBe('Your uploads will go to https://b.example first, and not to https://a.example.');
		expect(diff.items[0].detail).toContain('New order');
		expect(compareEvents(10063, list('a', 'b'), list('new', 'a', 'b')).warning).toContain('https://new.example first');
		const rest = compareEvents(10063, list('a', 'b', 'c'), list('a', 'c', 'b'));
		expect([rest.moved, rest.warning]).toEqual([true, '']);
		expect(compareEvents(10063, list('a', 'b'), list('a')).moved).toBe(false);
	});
	test('the tags of a profile count too', () => {
		const diff = compareEvents(0, event(0, [['i', 'github:ada', 'proof'], ['emoji', 'x', 'y']], '{"name":"Ada","about":"x"}'), event(0, [['emoji', 'x', 'y']], '{"name":"Ada"}'));
		expect(diff).toMatchObject({ removed: 2, kept: 2 });
		expect(diff.warning).toBe('This removes 1 field from your profile. This removes 1 tag from your profile.');
	});
	test('the content of each kind by its name', () => {
		expect(compareEvents(3, event(3, [], '{}'), event(3, [])).warning).toBe('This would be lost. The old relay data inside the list.');
		expect(compareEvents(10000, undefined, event(10000, [], 'secret'))).toMatchObject({ hidden: 'added', part: 'The private part of the list' });
		const both = compareEvents(10000, event(10000, [['p', key(1)], ['p', key(2)]], 'secret'), event(10000, [['p', key(1)]])).warning;
		expect(both).toContain('removes 1 entry');
		expect(both).toContain('private part');
	});
	test('nothing changes only when not a letter does', () => {
		const a = ['p', key(1)], b = ['p', key(2)];
		expect(compareEvents(3, event(3, [a, b]), event(3, [a, b])).same).toBe(true);
		const turned = compareEvents(3, event(3, [a, b]), event(3, [b, a]));
		expect([isSame(turned), turned.same]).toEqual([true, false]);
	});
	test('a relay written twice, to read and to write', () => {
		const twice = event(10002, [['r', 'wss://a.example', 'read'], ['r', 'wss://a.example', 'write']]);
		expect(compareEvents(10002, twice, event(10002, [['r', 'wss://a.example']])).changed).toBe(0);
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
	test('one dated in the future is the current one', () => {
		const later = signed(Math.floor(Date.now() / 1000) + 86400, []);
		expect(pickNewest([signed(100, []), later], [10002], author).get(10002)?.id).toBe(later.id);
	});
	test('dead relays leave it to the person, and one kind does not decide for another', () => {
		const usual = ['a', 'b', 'c', 'd'], own = ['x', 'y', 'z', 'w'], found = new Map([[10002, signed(1, [])]]);
		expect(trustOf([10002], found, usual, own, [...usual, 'x'])).toBe('sure');
		expect(trustOf([10063], found, usual, own, [...usual, 'x'])).toBe('partly');
		expect(trustOf([10002], found, usual, own, usual)).toBe('partly');
		expect(trustOf([10002], found, usual, own, ['a', 'b'])).toBe('no');
	});
	test('with many starting relays, one of every four can be silent', () => {
		const usual = Array.from({ length: 12 }, (_, i) => `r${i}`), none = new Map<number, NostrEvent>();
		expect(isSure([3], none, usual, [], usual.slice(3))).toBe(true);
		expect(isSure([3], none, usual, [], usual.slice(4))).toBe(false);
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
