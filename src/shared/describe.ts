/** A request in plain words, for the signing window. */
import { isAddressable, isKnown, kindTitle, needsCompare } from './kinds';
import { count, isHexKey, plain, shortNpub } from './text';
import type { Call } from './types';

interface Described { title: string; hint: string; facts: [string, string][]; body: string; warnings: string[] }

const tag = (tags: string[][], name: string): string => tags.find(t => t[0] == name)?.[1] || '';
const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return ''; } };

const describe = (call: Call, origin: string, now: number): Described => {
	const none = { facts: [], body: '', warnings: [] };
	if (call.method == 'getPublicKey') return { ...none, title: 'See your public key', hint: 'The site will know which key is yours. It can\'t sign anything with it.' };
	if (call.method == 'getRelays') return { ...none, title: 'See your public key and relays', hint: 'The site will know which key is yours and where you publish.' };
	if (call.method == 'nip04.encrypt' || call.method == 'nip44.encrypt') return { ...none, title: 'Encrypt a message', hint: 'The result goes back to the site, which can send it.', facts: [['For', shortNpub(call.peer)]], body: plain(call.text) };
	if (call.method == 'nip04.decrypt' || call.method == 'nip44.decrypt') return { ...none, title: 'Read a private message', hint: 'The site will see what it says. This is asked every time.', facts: [['Between you and', shortNpub(call.peer)]] };
	if (call.method != 'signEvent') return { ...none, title: 'Unknown request', hint: '' };

	const { kind, tags, content, created_at } = call.event;
	const facts: [string, string][] = [];
	const warnings: string[] = [];
	let hint = `Kind ${kind}.`;
	let body = '';
	if (kind == 27235) {
		const target = tag(tags, 'u');
		const host = hostOf(target);
		facts.push(['Address', plain(target, 500) || 'None'], ['Method', plain(tag(tags, 'method'), 20) || 'None']);
		hint += ' Whoever gets this signature can act as you at that address for a short time.';
		if (!host) warnings.push('It does not name a valid address. Reject it unless you know why.');
		else if (host != hostOf(origin)) warnings.push(`This signs you in to ${host}, which is not the site that asks.`);
	} else if (kind == 24242) {
		const verb = tag(tags, 't');
		const servers = tags.filter(t => t[0] == 'server').map(t => t[1]);
		facts.push(['Action', plain(verb, 40) || 'None'], ['Servers', plain(servers.join(', '), 300) || 'Any file server']);
		hint += ' It lets the site act on a file server as you.';
		if (verb == 'delete') warnings.push('This can delete files you uploaded.');
	} else if (kind == 22242) {
		facts.push(['Relay', plain(tag(tags, 'relay'), 300) || 'None']);
		hint += ' The relay will know you are connected.';
	} else if (kind == 5) {
		facts.push(['Deletes', count(tags.filter(t => t[0] == 'e' || t[0] == 'a').length, 'thing')]);
		body = plain(content);
	} else if (needsCompare(kind)) {
		hint += kind == 10002 ? ' Apps read it to know where to find you.' : kind == 10063 ? ' Apps read it to know where your files are.' : kind == 10050 ? ' Apps read it to know where to send you private messages.' : '';
		if (isAddressable(kind)) facts.push(['List', plain(tag(tags, 'd'), 200) || 'Without a name']);
	} else {
		if (!isKnown(kind)) hint += ' Look at the full event before you sign it.';
		if (isAddressable(kind)) {
			facts.push(['Name', plain(tag(tags, 'title') || tag(tags, 'd'), 200) || 'None']);
			warnings.push('It replaces what you published before with the same name. That copy was not read.');
		}
		const people = tags.filter(t => t[0] == 'p' && isHexKey(t[1]));
		if (people.length) facts.push(['Mentions', people.length == 1 ? shortNpub(people[0][1]) : count(people.length, 'person', 'people')]);
		body = plain(content);
	}
	if (created_at > now + 900) warnings.push(needsCompare(kind) ? 'It is dated in the future. Your later changes could be ignored until then.' : 'It is dated in the future.');
	return { title: kindTitle(kind), hint, facts, body, warnings };
};

export type { Described };
export { describe };
