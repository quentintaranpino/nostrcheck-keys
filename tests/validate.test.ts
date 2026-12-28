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
		for (const text of ['', 'x'.repeat(65536), 'ñ'.repeat(40000)]) expect(checkCall('nip44.encrypt', [KEY, text], NOW)).toHaveProperty('error');
		expect(checkCall('nip44.encrypt', [KEY, 'x'.repeat(65535)], NOW)).toHaveProperty('call');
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
	const sign = (kind: number, tags: string[][], created_at = NOW, content = '') => describe({ method: 'signEvent', pubkey: '', event: { kind, tags, content, created_at } }, 'https://a.example', NOW);
	const ends = ['expiration', String(NOW + 300)];
	test('two addresses are both shown, and the other site is named', () => {
		const { facts, warnings } = sign(27235, [['u', 'https://a.example/login', 'x'], ['u', 'https://b.example/api'], ['method', 'GET'], ['method', 'DELETE']]);
		expect(facts).toEqual([['Address', 'https://a.example/login'], ['Address', 'https://b.example/api'], ['Method', 'GET'], ['Method', 'DELETE']]);
		expect(warnings.join()).toContain('2 addresses');
		expect(warnings.join()).toContain('2 methods');
		expect(warnings.join()).toContain('signs you in to b.example');
	});
	test('every action on a file server', () => {
		const { facts, warnings } = sign(24242, [['t', 'get'], ['t', 'delete'], ['server', 'a.example'], ['server', 'b.example'], ends]);
		expect(facts.slice(0, 3)).toEqual([['Action', 'get, delete'], ['Servers', 'a.example, b.example'], ['Files', 'Any file']]);
		expect(warnings).toEqual(['This can delete files you uploaded, and it does not say which.']);
		expect(sign(24242, [['t', 'upload'], ['t', 'media'], ['x', KEY], ends]).warnings).toEqual([]);
	});
	test('a long or endless authorization', () => {
		expect(sign(24242, [['t', 'get'], ['expiration', String(NOW + 90000)]]).warnings[0]).toContain('more than a day');
		for (const tags of [[], [['expiration', 'never']], [['expiration', '9'.repeat(30)]]]) {
			const { facts, warnings } = sign(24242, [['t', 'get'], ...tags]);
			expect(facts.slice(-1)[0]).toEqual(['Valid until', 'No end date']);
			expect(warnings[0]).toContain('more than a day');
		}
	});
	test('two relays or two names', () => {
		expect(sign(22242, [['relay', 'wss://a.example'], ['relay', 'wss://b.example']]).warnings[0]).toContain('2 relays');
		expect(sign(30000, [['d', 'a'], ['d', 'b']]).warnings[0]).toContain('2 names');
		expect(sign(30023, [['title', 'Other'], ['d', 'mine']]).facts).toEqual([['Title', 'Other'], ['Name', 'mine']]);
	});
	test('erasing everything has its own words', () => {
		const { title, facts, warnings } = sign(62, [['relay', 'ALL_RELAYS']]);
		expect([title, facts[0][1]]).toEqual(['Erase everything from relays', 'All of them']);
		expect(warnings[0]).toContain('can\'t be undone');
	});
	test('a deletion says how many things and which', () => {
		const { facts, warnings } = sign(5, [['e', KEY], ['a', `30023:${KEY}:my:post`], ['a', `10002:${KEY}:`], ['k', '1']]);
		expect(facts).toEqual([['Deletes', '3 things'], ['Event', 'aaaaaaaaaaaa…aaaaaaaa'], ['Article', 'my:post'], ['Relay list', 'Without a name']]);
		expect(warnings[0]).toContain('article, relay list');
		const many = sign(5, Array(25).fill(['e', KEY]));
		expect(many.facts.slice(-1)[0]).toEqual(['And', '15 more, in the full event']);
		expect(many.warnings).toEqual([]);
	});
	test('an old date is said, but not in a private message, where it is on purpose', () => {
		expect(sign(1, [], NOW - 86400 * 400).warnings[0]).toContain('old date');
		expect(sign(1, [], NOW - 60).warnings).toEqual([]);
		expect(sign(13, [], NOW - 86400).warnings).toEqual([]);
	});
	test('long text is given whole to the window', () => {
		expect(sign(1, [], NOW, 'x'.repeat(200000)).body).toHaveLength(200000);
	});
	test('unknown kinds say so', () => {
		expect(describe({ method: 'signEvent', pubkey: '', event: { kind: 7777, tags: [], content: '', created_at: NOW } }, 'https://a.example', NOW).title).toContain('does not know');
	});
	test('direction marks do not reach the screen', () => {
		expect(plain('pay \u202Eevil')).toBe('pay \uFFFDevil');
	});
	test('what draws nothing is marked, and what emoji and names need is not', () => {
		for (const char of ['\u00AD', '\u034F', '\u115F', '\u180E', '\u2028', '\u3164', '\uFFA0', '\u{E0041}', '\u{E0100}', '\u200D\u200D']) expect(plain(`a${char}b`)).toMatch(/^a\uFFFD+b$/);
		for (const text of ['👨‍👩‍👧', '❤️', '🏴󠁧󠁢󠁥󠁮󠁧󠁿', '葛󠄀', 'می‌خواهم', 'añb\n\tc']) expect(plain(text)).toBe(text);
	});
});
