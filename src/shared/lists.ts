/** Relay and file server lists, worked out without touching the rest of each event. No network here. */
import type { NostrEvent, RelayEntry } from './types';

type Next = { tags: string[][]; content: string };

const isRelayUrl = (value: unknown): value is string => typeof value == 'string' && /^wss?:\/\/[^\s"'<>]+$/i.test(value);
const isServerUrl = (value: unknown): value is string => typeof value == 'string' && /^https?:\/\/[^\s"'<>]+$/i.test(value);

/** The same address written in one way. The path keeps its case. */
const normUrl = (value: string): string => {
	const text = value.trim();
	try {
		const url = new URL(text);
		return `${url.protocol}//${url.host}${url.pathname}${url.search}`.replace(/\/+$/, '');
	} catch { return text.replace(/\/+$/, ''); }
};

/** What someone typed, as an address of a relay or a file server. Empty when it can't be one. */
const typedUrl = (value: string, scheme: 'wss' | 'https'): string => {
	const text = value.trim();
	const full = /^[a-z]+:\/\//i.test(text) ? text : `${scheme}://${text}`;
	if (!(scheme == 'wss' ? isRelayUrl(full) : isServerUrl(full))) return '';
	try {
		const url = new URL(full);
		if (!url.hostname || url.username || url.password) return '';
		return scheme == 'wss' ? normUrl(full) : url.origin;
	} catch { return ''; }
};

const isLoopback = (url: string): boolean => { try { return ['localhost', '127.0.0.1'].includes(new URL(url).hostname); } catch { return false; } };

/** False for what only works on this computer or its network. */
const isPublic = (url: string): boolean => {
	let name = '';
	try { name = new URL(url).hostname.toLowerCase(); } catch { return false; }
	return name.includes('.') && !/(^|\.)(localhost|local|lan|internal|home|test)$/.test(name) && !/^(0\.|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)[\d.]+$/.test(name);
};

/** The relay list (10002) and the private message relays (10050) as one list. */
const readRelays = (general?: NostrEvent, inbox?: NostrEvent): RelayEntry[] => {
	const byUrl = new Map<string, RelayEntry>();
	const entry = (url: string): RelayEntry => {
		const key = normUrl(url);
		const known = byUrl.get(key) || { url: key, read: false, write: false, inbox: false };
		byUrl.set(key, known);
		return known;
	};
	for (const tag of general?.tags || []) {
		if (tag[0] != 'r' || !isRelayUrl(tag[1])) continue;
		const relay = entry(tag[1]);
		if (tag[2] != 'write') relay.read = true;
		if (tag[2] != 'read') relay.write = true;
	}
	for (const tag of inbox?.tags || []) if (tag[0] == 'relay' && isRelayUrl(tag[1])) entry(tag[1]).inbox = true;
	return [...byUrl.values()];
};

const readServers = (event?: Pick<NostrEvent, 'tags'>): string[] => (event?.tags || []).filter(t => t[0] == 'server' && isServerUrl(t[1])).map(t => t[1]);

/** The entries of one tag replaced. Everything else in the event stays. */
const withEntries = (before: NostrEvent | undefined, name: string, isEntry: (value: unknown) => boolean, entries: string[][]): Next => ({
	tags: [...entries, ...(before?.tags || []).filter(t => t[0] != name || !isEntry(t[1]))],
	content: before?.content || '',
});

const nextRelayList = (before: NostrEvent | undefined, relays: RelayEntry[]): Next =>
	withEntries(before, 'r', isRelayUrl, relays.filter(r => r.read || r.write).map(r => r.read && r.write ? ['r', r.url] : ['r', r.url, r.read ? 'read' : 'write']));

const nextInbox = (before: NostrEvent | undefined, relays: RelayEntry[]): Next =>
	withEntries(before, 'relay', isRelayUrl, relays.filter(r => r.inbox).map(r => ['relay', r.url]));

const nextServers = (before: NostrEvent | undefined, servers: string[]): Next =>
	withEntries(before, 'server', isServerUrl, servers.map(url => before?.tags.find(t => t[0] == 'server' && t[1] == url) || ['server', url]));

/** Only from a public https address, so a profile can't make the browser call something at home. */
const pictureUrl = (text: string): string => {
	try { const { href, protocol } = new URL(text); return protocol == 'https:' && href.length <= 2000 && isPublic(href) ? href : ''; } catch { return ''; }
};

/** Name and address of a profile. */
const readProfile = (event?: NostrEvent): { name: string; address: string; about: string; picture: string; banner: string } => {
	try {
		const data = JSON.parse(event?.content || '{}');
		const text = (value: unknown): string => typeof value == 'string' ? value.trim() : '';
		return { name: text(data?.display_name) || text(data?.name), address: text(data?.nip05), about: text(data?.about), picture: pictureUrl(text(data?.picture)), banner: pictureUrl(text(data?.banner)) };
	} catch { return { name: '', address: '', about: '', picture: '', banner: '' }; }
};

export type { Next };
export { isLoopback, isPublic, isRelayUrl, isServerUrl, nextInbox, nextRelayList, nextServers, normUrl, readProfile, readRelays, readServers, typedUrl };
