import { expect, test } from 'vitest';
import { describe, namedIn } from '../src/shared/describe';
import { shortNpub } from '../src/shared/text';

const [ana, bob, eve] = ['aa', 'bb', 'cc'].map(two => two.repeat(32));
const id = 'dd'.repeat(32);
const sign = (kind: number, tags: string[][]) => ({ method: 'signEvent' as const, pubkey: '', event: { kind, tags, content: '', created_at: 1000 } });
const facts = (kind: number, tags: string[][], names = {}) => describe(sign(kind, tags), 'https://a.example', 1000, names).facts;

test('an answer says who gets it, by name and with the key', () => {
	expect(facts(1, [['e', id, '', 'root'], ['p', ana]], { [ana]: 'Ana' })).toEqual([['Replies to', `Ana (${shortNpub(ana)})`]]);
	expect(facts(1, [['e', id], ['p', ana]])).toEqual([['Replies to', shortNpub(ana)]]);
	expect(facts(1111, [['e', id], ['p', ana]])).toEqual([['Replies to', shortNpub(ana)]]);
});

test('in a thread the rest are mentioned', () => {
	const thread = [['e', id, '', 'root', ana], ['e', id, '', 'reply', bob], ['p', ana], ['p', bob]];
	expect(facts(1, thread, { [ana]: 'Ana', [bob]: 'Bob' })).toEqual([['Replies to', `Bob (${shortNpub(bob)})`], ['Mentions', `Ana (${shortNpub(ana)})`]]);
	expect(facts(1, [['e', id, '', 'root'], ['p', ana], ['p', bob]])).toEqual([['Replies to', `${shortNpub(ana)}, ${shortNpub(bob)}`]]);
});

test('a note that answers nobody mentions, and a reaction is for somebody', () => {
	expect(facts(1, [['p', ana]])[0][0]).toBe('Mentions');
	expect(facts(1, [['e', id, '', 'mention'], ['p', ana]])[0][0]).toBe('Mentions');
	expect(facts(7, [['e', id], ['p', ana]])[0][0]).toBe('For');
	expect(facts(1, [ana, bob, eve, id].map(key => ['p', key]))).toEqual([['Mentions', '4 people']]);
});

test('names are never asked for a private message', () => {
	expect(namedIn(sign(1, [['p', ana], ['p', ana]]))).toEqual([ana]);
	for (const kind of [4, 13, 14, 1059]) expect(namedIn(sign(kind, [['p', ana]]))).toEqual([]);
	expect(namedIn({ method: 'nip44.decrypt', peer: ana, text: 'x' })).toEqual([]);
});

test('the data an app keeps has a name and can be remembered', async () => {
	const { title, hint, warnings } = describe(sign(30078, [['d', 'nostter-read']]), 'https://a.example', 1000);
	expect(title).toBe('Save data of an app');
	expect(hint).not.toContain('full event');
	expect(warnings).toEqual([]);
	const { canRemember } = await import('../src/background/grants');
	expect(canRemember(sign(30078, []), 'https://a.example')).toBe(true);
});
