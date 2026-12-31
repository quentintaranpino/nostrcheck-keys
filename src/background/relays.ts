/**
 * Talking to relays. A profile or a list is one event that replaces the one
 * before, so a change made on an old or missing copy would drop the rest.
 * `readLatest` finds the newest copy with a valid signature on the relays of
 * the key, and `trust` tells whether enough of them answered to believe it.
 */
import { verifyEvent } from 'nostr-tools/pure';
import { isAddressable } from '../shared/kinds';
import { isLoopback, isRelayUrl, normUrl, readProfile } from '../shared/lists';
import type { Heard, NostrEvent, Trust } from '../shared/types';
import { checkEvent, isObject } from '../shared/validate';
import { note, recall } from './store';

interface Filter { kinds?: number[]; authors: string[]; limit: number; until?: number; '#d'?: string[] }
interface Current { events: Map<number, NostrEvent>; relays: string[]; quiet: string[]; heard: Heard; trust: (...kinds: number[]) => Trust }

const TIMEOUT = 5000;
const MAX_MESSAGE = 3 * 1024 * 1024;

// Published from here. Relays can take a while to serve it.
type Sent = Record<string, NostrEvent>;

// Without encryption only on this computer.
const canReach = (url: string): boolean => /^wss:/i.test(url) || isLoopback(url);

/** One connection. `onMessage` returns a value to finish with it. */
const talk = <T>(url: string, first: unknown[], failed: T, onMessage: (data: unknown[]) => T | undefined): Promise<T> => new Promise(resolve => {
	let socket: WebSocket;
	if (!canReach(url)) { resolve(failed); return; }
	try { socket = new WebSocket(url); } catch { resolve(failed); return; }
	const finish = (value: T): void => { clearTimeout(timer); try { socket.close(); } catch { /* closed */ } resolve(value); };
	const timer = setTimeout(() => finish(failed), TIMEOUT);
	socket.addEventListener('open', () => socket.send(JSON.stringify(first)));
	socket.addEventListener('error', () => finish(failed));
	socket.addEventListener('close', () => finish(failed));
	socket.addEventListener('message', message => {
		if (typeof message.data != 'string' || message.data.length > MAX_MESSAGE) return;
		let data: unknown;
		try { data = JSON.parse(message.data); } catch { return; }
		if (!Array.isArray(data)) return;
		const value = onMessage(data);
		if (value !== undefined) finish(value);
	});
});

const readEvent = (value: unknown): NostrEvent | null => {
	const event = checkEvent(value, 0);
	if (!event || !isObject(value)) return null;
	const { id, pubkey, sig } = value;
	if (typeof id != 'string' || typeof pubkey != 'string' || typeof sig != 'string') return null;
	const whole = { ...event, id, pubkey, sig };
	try { return verifyEvent(whole) ? { ...event, id, pubkey, sig } : null; } catch { return null; }
};

const ask = async (url: string, filters: Filter[]): Promise<{ url: string; found: unknown[]; answered: boolean }> => {
	const found: unknown[] = [];
	const sub = 'k' + Math.random().toString(36).slice(2, 10);
	const answered = await talk(url, ['REQ', sub, ...filters], false, data => {
		if (data[1] != sub) return undefined;
		if (data[0] == 'EOSE') return true;
		if (data[0] == 'CLOSED') return false;
		if (data[0] == 'EVENT' && found.length < 50) found.push(data[2]);
		return undefined;
	});
	return { url, found, answered };
};

const nameOf = (event: { tags: string[][] }): string => event.tags.find(t => t[0] == 'd')?.[1] || '';

/** The newest valid copy of each kind, also when it is dated in the future, because relays keep that one. `name` is the one of an addressable kind. */
const pickNewest = (found: unknown[], kinds: number[], author: string, name = ''): Map<number, NostrEvent> => {
	const newest = new Map<number, NostrEvent>();
	const candidates = found.filter((e): e is NostrEvent => isObject(e) && e.pubkey == author && kinds.includes(e.kind as number) && typeof e.created_at == 'number')
		.sort((a, b) => b.created_at - a.created_at || (String(a.id) < String(b.id) ? -1 : 1));
	for (const candidate of candidates) {
		if (newest.has(candidate.kind)) continue;
		const event = readEvent(candidate);
		if (event && (!isAddressable(event.kind) || nameOf(event) == name)) newest.set(event.kind, event);
	}
	return newest;
};

/** One of the starting relays can be missing, or one of every four. */
const isQuorum = (usual: string[], answered: string[]): boolean => usual.filter(url => answered.includes(url)).length >= Math.max(Math.min(2, usual.length), usual.length - Math.max(1, Math.floor(usual.length / 4)));

const isSure = (kinds: number[], events: Map<number, NostrEvent>, usual: string[], own: string[], answered: string[], isNew = false): boolean => {
	const heard = (urls: string[]): number => urls.filter(url => answered.includes(url)).length;
	if (answered.length < 2 || own.length && !heard(own)) return false;
	if (kinds.every(kind => events.has(kind))) return true;
	// "There is none" starts a list from nothing, so it needs more relays than one that was found.
	return isNew || isQuorum(usual, answered) && heard(own) >= own.length / 2;
};

/** Enough to read a list, enough only to repair it by hand, or neither. */
const trustOf = (kinds: number[], events: Map<number, NostrEvent>, usual: string[], own: string[], answered: string[], isNew = false): Trust =>
	kinds.every(kind => isSure([kind], events, usual, own, answered, isNew)) ? 'sure' : answered.length > 1 && isQuorum(usual, answered) ? 'partly' : 'no';

/** Nobody knew it a day ago, so it has nothing to lose when several relays are down. */
const isNewKey = async (author: string, answered: string[]): Promise<boolean> => {
	if (answered.length < 3) return false;
	const older = await Promise.all(answered.map(url => ask(url, [{ authors: [author], until: Math.floor(Date.now() / 1000) - 86400, limit: 1 }])));
	return older.filter(a => a.answered).length >= 3 && older.every(a => !a.found.some(e => isObject(e) && e.pubkey == author));
};

const readLatest = async (author: string, kinds: number[], start: string[], name = ''): Promise<Current> => {
	const usual = [...new Set(start.map(normUrl))];
	const plainKinds = [...new Set([...kinds.filter(k => !isAddressable(k)), 10002])];
	const named = kinds.filter(isAddressable);
	const filters: Filter[] = [{ kinds: plainKinds, authors: [author], limit: plainKinds.length * 2 }];
	if (named.length) filters.push({ kinds: named, authors: [author], '#d': [name], limit: named.length * 2 });
	const read = (urls: string[]) => Promise.all(urls.map(url => ask(url, filters)));

	const answers = await read(usual);
	const mine = Object.values(await recall<Sent>('sent') ?? {});
	const relayList = pickNewest([...answers.flatMap(a => a.found), ...mine], [10002], author).get(10002);
	const listed = [...new Set((relayList?.tags || []).filter(t => t[0] == 'r' && isRelayUrl(t[1]) && t[2] != 'read').map(t => normUrl(t[1])))];
	// The ones without encryption are never asked, so they don't count as silent unless there is no other.
	const own = (listed.some(canReach) ? listed.filter(canReach) : listed).slice(0, 10);
	answers.push(...await read(own.filter(url => !usual.includes(url))));
	const answered = answers.filter(a => a.answered).map(a => a.url);
	const events = pickNewest([...answers.flatMap(a => a.found), ...mine], kinds, author, name);
	const quiet = listed.filter(url => !answered.includes(url) && (own.includes(url) || !canReach(url)));
	const ownAnswered = own.filter(url => answered.includes(url)).length;
	const weak = own.length ? ownAnswered < own.length / 2 : answered.length < answers.length / 2;
	const isNew = kinds.some(kind => !isSure([kind], events, usual, own, answered)) && await isNewKey(author, answered);
	return {
		events, quiet, relays: [...new Set([...own, ...usual])],
		heard: { answered: answered.length, asked: answers.length, ownAnswered, ownAsked: own.length, weak },
		trust: (...some) => trustOf(some, events, usual, own, answered, isNew),
	};
};

const known = new Map<string, string>();

/** What people call themselves. Only to show it, so the first relay that knows them all is enough. */
const readNames = async (people: string[], relays: string[]): Promise<Record<string, string>> => {
	const missing = people.filter(pubkey => !known.has(pubkey));
	const newest = new Map<string, NostrEvent>();
	let left = relays.length;
	if (missing.length && left) await new Promise<void>(done => {
		for (const url of relays) ask(url, [{ kinds: [0], authors: missing, limit: missing.length * 2 }]).then(({ found }) => {
			for (const pubkey of missing) {
				const event = pickNewest(found, [0], pubkey).get(0);
				if (event && event.created_at > (newest.get(pubkey)?.created_at ?? -1)) newest.set(pubkey, event);
			}
			if (!--left || newest.size == missing.length) done();
		});
	});
	for (const [pubkey, event] of newest) known.set(pubkey, readProfile(event).name);
	return Object.fromEntries(people.filter(pubkey => known.get(pubkey)).map(pubkey => [pubkey, known.get(pubkey)!]));
};

/** How many relays took it. */
const publish = async (relays: string[], event: NostrEvent): Promise<{ accepted: number; asked: number }> => {
	const urls = [...new Set(relays)];
	const taken = await Promise.all(urls.map(url => talk(url, ['EVENT', event], false, data => data[0] == 'OK' && data[1] == event.id ? data[2] == true : undefined)));
	const accepted = taken.filter(Boolean).length;
	if (accepted) await note('sent', { ...await recall<Sent>('sent'), [`${event.pubkey} ${event.kind}`]: event });
	return { accepted, asked: urls.length };
};

export type { Current };
export { isSure, nameOf, pickNewest, publish, readLatest, readNames, trustOf };
