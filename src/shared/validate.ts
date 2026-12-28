/** Everything that comes from outside is checked here before it is used. */
import { isHexKey } from './text';
import type { Call, Template } from './types';

const MAX_EVENT = 1024 * 1024;
const MAX_TAGS = 20000;
const MAX_TEXT = 256 * 1024;
// The most that NIP-44 can carry, in bytes.
const MAX_NIP44 = 65535;

type Checked = { call: Call } | { error: string };
interface Sender { id?: string; url?: string; origin?: string; frameId?: number; tab?: unknown }

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value == 'object' && !Array.isArray(value);

/** A new event with the known fields only, or null. */
const checkEvent = (value: unknown, now: number): Template | null => {
	if (!isObject(value)) return null;
	const { kind, tags = [], content = '', created_at = now } = value;
	if (typeof kind != 'number' || !Number.isInteger(kind) || kind < 0 || kind > 65535) return null;
	if (typeof created_at != 'number' || !Number.isInteger(created_at) || created_at < 0 || created_at > 0xffffffff) return null;
	if (typeof content != 'string' || content.length > MAX_EVENT) return null;
	if (!Array.isArray(tags) || tags.length > MAX_TAGS) return null;
	let size = content.length;
	for (const tag of tags) {
		if (!Array.isArray(tag)) return null;
		for (const part of tag) {
			if (typeof part != 'string') return null;
			size += part.length + 3;
		}
		if (size > MAX_EVENT) return null;
	}
	return { kind, tags: tags.map(tag => [...tag]), content, created_at };
};

/** A request from a page. Only the NIP-07 methods exist. */
const checkCall = (method: unknown, params: unknown, now: number): Checked => {
	const args = Array.isArray(params) ? params : [];
	switch (method) {
		case 'getPublicKey':
		case 'getRelays':
			return { call: { method } };
		case 'signEvent': {
			const event = checkEvent(args[0], now);
			if (!event) return { error: 'The event is not valid' };
			const asked = (args[0] as { pubkey?: unknown }).pubkey;
			if (asked != undefined && asked !== '' && !isHexKey(asked)) return { error: 'The event is not valid' };
			return { call: { method, event, pubkey: isHexKey(asked) ? asked : '' } };
		}
		case 'nip04.encrypt':
		case 'nip04.decrypt':
		case 'nip44.encrypt':
		case 'nip44.decrypt': {
			const [peer, text] = args;
			if (!isHexKey(peer)) return { error: 'The other public key is not valid' };
			if (typeof text != 'string' || text.length > MAX_TEXT) return { error: 'The text is not valid' };
			// Said now, and not after the person has approved it.
			if (method == 'nip44.encrypt' && (!text || new TextEncoder().encode(text).length > MAX_NIP44)) return { error: 'NIP-44 takes from 1 to 65535 bytes of text' };
			return { call: { method, peer, text } };
		}
		default:
			return { error: 'Unknown method' };
	}
};

/** The site behind a message, from what the browser says about its sender. Empty when it is not a web page. */
const siteOrigin = (sender: Sender | undefined, ownId: string): string => {
	if (!sender || sender.id != ownId || !sender.tab || sender.frameId !== 0) return '';
	try {
		const origin = sender.origin ?? new URL(sender.url || '').origin;
		const url = new URL(origin);
		return /^https?:$/.test(url.protocol) && url.origin == origin ? origin : '';
	} catch { return ''; }
};

/** True only for the pages of this extension. */
const isOwnPage = (sender: Sender | undefined, ownId: string, base: string): boolean => {
	if (!sender || sender.id != ownId || !sender.url || !base || !sender.url.startsWith(base)) return false;
	return sender.origin == undefined || sender.origin == base.replace(/\/$/, '');
};

export type { Sender };
export { MAX_EVENT, MAX_TEXT, checkCall, checkEvent, isObject, isOwnPage, siteOrigin };
