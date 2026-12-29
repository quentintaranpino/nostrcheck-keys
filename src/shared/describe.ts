/** A request in plain words, for the signing window. */
import { lower, t, type Key } from './i18n';
import { isAddressable, isKnown, isReplaceable, kindName, kindTitle, needsCompare } from './kinds';
import { dateOf, isHexKey, plain, shortNpub } from './text';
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
	const facts: [string, string][] = [[t('fact.deletes'), t('fact.things', { n: things.length })]];
	const whole = new Set<string>();
	for (const [i, [name, value = '']] of things.entries()) {
		const [kind, , ...rest] = value.split(':');
		const what = name == 'a' && /^\d{1,5}$/.test(kind) ? kindName(Number(kind)) : '';
		if (what && (isReplaceable(Number(kind)) || isAddressable(Number(kind)))) whole.add(lower(what));
		if (i < LISTED) facts.push(name == 'e' ? [t('fact.event'), plain(value.length > 24 ? `${value.slice(0, 12)}…${value.slice(-8)}` : value, 40) || t('fact.none')] : [what || t('fact.address'), plain(what ? rest.join(':') : value, 200) || t('fact.no-name')]);
	}
	if (things.length > LISTED) facts.push([t('fact.and'), t('fact.more', { n: things.length - LISTED })]);
	return { facts, warnings: whole.size ? [t('warn.whole', { what: plain([...whole].slice(0, 5).join(', '), 200) })] : [] };
};

const describe = (call: Call, origin: string, now: number): Described => {
	const none = { facts: [], body: '', warnings: [] };
	if (call.method == 'getPublicKey') return { ...none, title: t('what.key'), hint: t('what.key.hint') };
	if (call.method == 'getRelays') return { ...none, title: t('what.relays'), hint: t('what.relays.hint') };
	if (call.method == 'nip04.encrypt' || call.method == 'nip44.encrypt') return { ...none, title: t('what.encrypt'), hint: t('what.encrypt.hint'), facts: [[t('fact.for'), shortNpub(call.peer)]], body: all(call.text) };
	if (call.method == 'nip04.decrypt' || call.method == 'nip44.decrypt') return { ...none, title: t('what.decrypt'), hint: t('what.decrypt.hint'), facts: [[t('fact.with'), shortNpub(call.peer)]] };
	if (call.method != 'signEvent') return { ...none, title: t('what.unknown'), hint: '' };

	const { kind, tags, content, created_at } = call.event;
	const facts: [string, string][] = [];
	const warnings: string[] = [];
	const hints = [t('hint.kind', { kind: String(kind) })];
	let body = '';
	/** Shows every value of a tag that should be there once, and warns when it is not. */
	const once = (name: string, label: Key, many: Key, max = 500): string[] => {
		const values = valuesOf(tags, name);
		for (const value of values.length ? values.slice(0, LISTED) : ['']) facts.push([t(label), plain(value, max) || t('fact.none')]);
		if (values.length > 1) warnings.push(t(many, { n: values.length }));
		return values;
	};
	if (kind == 27235) {
		const targets = once('u', 'fact.address', 'warn.many.u');
		once('method', 'fact.method', 'warn.many.method', 20);
		hints.push(t('hint.sign-in'));
		const hosts = targets.map(hostOf);
		const others = [...new Set(hosts)].filter(host => host && host != hostOf(origin));
		if (!hosts.length || hosts.includes('')) warnings.push(t('warn.no-address'));
		if (others.length) warnings.push(t('warn.other-site', { hosts: plain(others.slice(0, 5).join(', '), 500) }));
	} else if (kind == 24242) {
		const verbs = [...new Set(valuesOf(tags, 't'))];
		const files = new Set(valuesOf(tags, 'x')).size;
		facts.push([t('fact.action'), plain(verbs.join(', '), 300) || t('fact.none')], [t('fact.servers'), plain(valuesOf(tags, 'server').join(', '), 1000) || t('fact.any-server')], [t('fact.files'), files ? t('fact.files-n', { n: files }) : t('fact.any-file')]);
		hints.push(t('hint.files'));
		if (verbs.some(verb => verb.trim().toLowerCase() == 'delete')) warnings.push(t(files ? 'warn.delete-some' : 'warn.delete-any'));
		const ends = valuesOf(tags, 'expiration');
		const until = Math.max(...ends.map(end => /^\d+$/.test(end) ? Number(end) : Infinity));
		facts.push([t('fact.until'), ends.length && dateOf(until) || t('fact.no-end')]);
		if (ends.length > 1) warnings.push(t('warn.many-ends'));
		if (!ends.length || until > now + DAY) warnings.push(t('warn.long'));
	} else if (kind == 22242) {
		once('relay', 'fact.relay', 'warn.many.relay', 300);
		hints.push(t('hint.relay'));
	} else if (kind == 62) {
		const relays = valuesOf(tags, 'relay');
		facts.push([t('fact.relays'), relays.includes('ALL_RELAYS') || !relays.length ? t('fact.all-relays') : plain(relays.join(', '), 1000)]);
		warnings.push(t('warn.erase'));
		body = all(content);
	} else if (kind == 5) {
		const what = deleted(tags);
		facts.push(...what.facts);
		warnings.push(...what.warnings);
		body = all(content);
	} else if (needsCompare(kind)) {
		if (kind == 10002) hints.push(t('hint.relays'));
		if (kind == 10063) hints.push(t('hint.servers'));
		if (kind == 10050) hints.push(t('hint.inbox'));
		if (isAddressable(kind)) once('d', 'fact.list', 'warn.many.d', 200);
	} else {
		if (!isKnown(kind)) hints.push(t('hint.unknown'));
		if (isAddressable(kind)) {
			const titles = valuesOf(tags, 'title').filter(Boolean);
			if (titles.length) facts.push([t('fact.title'), plain(titles.join(', '), 300)]);
			once('d', 'fact.name', 'warn.many.d', 200);
			if (kind == 30064) {
				hints.push(t('hint.index'));
				const has = (name: string): boolean => tags.some(tag => tag[0] == name);
				facts.push([t('fact.readers'), t(!has('key') && has('selfEncryptedKey') ? 'fact.readers.you' : !has('key') && has('encryptedKey') ? 'fact.readers.link' : 'fact.readers.all')]);
			}
			warnings.push(t('warn.replaces'));
		}
		const people = tags.filter(t => t[0] == 'p' && isHexKey(t[1]));
		if (people.length) facts.push([t('fact.mentions'), people.length == 1 ? shortNpub(people[0][1]) : t('fact.people', { n: people.length })]);
		body = all(content);
	}
	if (created_at > now + 900) warnings.push(t(needsCompare(kind) ? 'warn.future-list' : 'warn.future'));
	// Private messages are given an old date on purpose.
	if (created_at < now - 3600 && kind != 13 && kind != 1059) warnings.push(t('warn.old', { date: dateOf(created_at) }));
	return { title: kindTitle(kind), hint: hints.join(' '), facts, body, warnings };
};

export type { Described };
export { describe };
