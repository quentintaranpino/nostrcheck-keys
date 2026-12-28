/** A request in plain words, for the signing window. */
import { isAddressable, isKnown, isReplaceable, kindName, kindTitle, needsCompare } from './kinds';
import { count, dateOf, isHexKey, plain, shortNpub } from './text';
import type { Call } from './types';

/** `body` is whole. The window shows it in parts when it is long. */
interface Described { title: string; hint: string; facts: [string, string][]; body: string; warnings: string[] }

const DAY = 86400;
const LISTED = 10;

/** All the values of a tag. The one that gets the event may not read the first. */
const valuesOf = (tags: string[][], name: string): string[] => tags.filter(t => t[0] == name).map(t => t[1] || '');
const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return ''; } };
const all = (text: string): string => plain(text, Infinity);

/** What a deletion names. Each event by its id, and each list or article by its kind and name. */
const deleted = (tags: string[][]): { facts: [string, string][]; warnings: string[] } => {
	const things = tags.filter(t => t[0] == 'e' || t[0] == 'a');
	const facts: [string, string][] = [['Deletes', count(things.length, 'thing')]];
	const whole = new Set<string>();
	for (const [i, [name, value = '']] of things.entries()) {
		const [kind, , ...rest] = value.split(':');
		const what = name == 'a' && /^\d{1,5}$/.test(kind) ? kindName(Number(kind)) : '';
		if (what && (isReplaceable(Number(kind)) || isAddressable(Number(kind)))) whole.add(what.toLowerCase());
		if (i < LISTED) facts.push(name == 'e' ? ['Event', plain(value.length > 24 ? `${value.slice(0, 12)}…${value.slice(-8)}` : value, 40) || 'None'] : [what || 'Address', plain(what ? rest.join(':') : value, 200) || 'Without a name']);
	}
	if (things.length > LISTED) facts.push(['And', `${(things.length - LISTED).toLocaleString('en')} more, in the full event`]);
	return { facts, warnings: whole.size ? [`This deletes something whole, not one note. It names ${plain([...whole].slice(0, 5).join(', '), 200)}.`] : [] };
};

const describe = (call: Call, origin: string, now: number): Described => {
	const none = { facts: [], body: '', warnings: [] };
	if (call.method == 'getPublicKey') return { ...none, title: 'See your public key', hint: 'The site will know which key is yours. It can\'t sign anything with it.' };
	if (call.method == 'getRelays') return { ...none, title: 'See your public key and relays', hint: 'The site will know which key is yours and where you publish.' };
	if (call.method == 'nip04.encrypt' || call.method == 'nip44.encrypt') return { ...none, title: 'Encrypt a message', hint: 'The result goes back to the site, which can send it.', facts: [['For', shortNpub(call.peer)]], body: all(call.text) };
	if (call.method == 'nip04.decrypt' || call.method == 'nip44.decrypt') return { ...none, title: 'Read a private message', hint: 'The site will see what it says. This is asked every time.', facts: [['Between you and', shortNpub(call.peer)]] };
	if (call.method != 'signEvent') return { ...none, title: 'Unknown request', hint: '' };

	const { kind, tags, content, created_at } = call.event;
	const facts: [string, string][] = [];
	const warnings: string[] = [];
	let hint = `Kind ${kind}.`;
	let body = '';
	/** Shows every value of a tag that should be there once, and warns when it is not. */
	const once = (name: string, label: string, many: string, max = 500): string[] => {
		const values = valuesOf(tags, name);
		for (const value of values.length ? values.slice(0, LISTED) : ['']) facts.push([label, plain(value, max) || 'None']);
		if (values.length > 1) warnings.push(`It has ${values.length.toLocaleString('en')} ${many} and should have one. Who gets it chooses which one counts. Reject it unless you know why.`);
		return values;
	};
	if (kind == 27235) {
		const targets = once('u', 'Address', 'addresses');
		once('method', 'Method', 'methods', 20);
		hint += ' Whoever gets this signature can act as you at that address for a short time.';
		const hosts = targets.map(hostOf);
		const others = [...new Set(hosts)].filter(host => host && host != hostOf(origin));
		if (!hosts.length || hosts.includes('')) warnings.push('It does not name a valid address. Reject it unless you know why.');
		if (others.length) warnings.push(`This signs you in to ${plain(others.slice(0, 5).join(', '), 500)}, which is not the site that asks.`);
	} else if (kind == 24242) {
		const verbs = [...new Set(valuesOf(tags, 't'))];
		const files = new Set(valuesOf(tags, 'x')).size;
		facts.push(['Action', plain(verbs.join(', '), 300) || 'None'], ['Servers', plain(valuesOf(tags, 'server').join(', '), 1000) || 'Any file server'], ['Files', files ? count(files, 'file') : 'Any file']);
		hint += ' It lets the site act on a file server as you.';
		if (verbs.some(verb => verb.trim().toLowerCase() == 'delete')) warnings.push(files ? 'This can delete files you uploaded.' : 'This can delete files you uploaded, and it does not say which.');
		const ends = valuesOf(tags, 'expiration');
		const until = Math.max(...ends.map(end => /^\d+$/.test(end) ? Number(end) : Infinity));
		facts.push(['Valid until', ends.length && dateOf(until) || 'No end date']);
		if (ends.length > 1) warnings.push('It has more than one end date. The latest is shown.');
		if (!ends.length || until > now + DAY) warnings.push('It is valid for more than a day. Whoever has it can use it until then.');
	} else if (kind == 22242) {
		once('relay', 'Relay', 'relays', 300);
		hint += ' The relay will know you are connected.';
	} else if (kind == 62) {
		const relays = valuesOf(tags, 'relay');
		facts.push(['Relays', relays.includes('ALL_RELAYS') || !relays.length ? 'All of them' : plain(relays.join(', '), 1000)]);
		warnings.push('This asks relays to erase everything you have published with this key, and to take nothing older again. It can\'t be undone.');
		body = all(content);
	} else if (kind == 5) {
		const what = deleted(tags);
		facts.push(...what.facts);
		warnings.push(...what.warnings);
		body = all(content);
	} else if (needsCompare(kind)) {
		hint += kind == 10002 ? ' Apps read it to know where to find you.' : kind == 10063 ? ' Apps read it to know where your files are.' : kind == 10050 ? ' Apps read it to know where to send you private messages.' : '';
		if (isAddressable(kind)) once('d', 'List', 'names', 200);
	} else {
		if (!isKnown(kind)) hint += ' Look at the full event before you sign it.';
		if (isAddressable(kind)) {
			const titles = valuesOf(tags, 'title').filter(Boolean);
			if (titles.length) facts.push(['Title', plain(titles.join(', '), 300)]);
			once('d', 'Name', 'names', 200);
			warnings.push('It replaces what you published before with the same name. That copy was not read.');
		}
		const people = tags.filter(t => t[0] == 'p' && isHexKey(t[1]));
		if (people.length) facts.push(['Mentions', people.length == 1 ? shortNpub(people[0][1]) : count(people.length, 'person', 'people')]);
		body = all(content);
	}
	if (created_at > now + 900) warnings.push(needsCompare(kind) ? 'It is dated in the future. Your later changes could be ignored until then.' : 'It is dated in the future.');
	// Private messages are given an old date on purpose.
	if (created_at < now - 3600 && kind != 13 && kind != 1059) warnings.push(`It has an old date, ${dateOf(created_at)}.`);
	return { title: kindTitle(kind), hint, facts, body, warnings };
};

export type { Described };
export { describe };
