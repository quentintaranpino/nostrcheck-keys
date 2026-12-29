/** What each site may do without asking. Always for one key, one thing and a limited time. */
import { LOW_RISK, isAddressable, needsCompare } from '../shared/kinds';
import type { Call, Grant } from '../shared/types';
import { now } from './api';
import { change, read } from './store';

/** In seconds. Zero is only this time. */
const DURATIONS = [0, 3600, 86400, 7 * 86400, 30 * 86400];

const whatOf = (call: Call): string => {
	switch (call.method) {
		case 'getPublicKey': case 'getRelays': return 'key';
		case 'signEvent': return `kind:${call.event.kind}`;
		case 'nip04.encrypt': case 'nip44.encrypt': return 'encrypt';
		default: return 'decrypt';
	}
};

const only = (tags: string[][], name: string): string => { const found = tags.filter(tag => tag[0] == name); return found.length == 1 ? found[0][1] || '' : ''; };

/** A sign in is only remembered for the address of the site itself, and a file permission never when it is to delete. */
const isOwnSignIn = (origin: string, { kind, tags }: { kind: number; tags: string[][] }): boolean => {
	if (kind == 22242) return true;
	if (kind == 24242) return ['upload', 'media', 'get', 'list'].includes(only(tags, 't'));
	try { return kind == 27235 && new URL(only(tags, 'u')).origin == origin; } catch { return false; }
};

/** The index that Iris and others built on Hashtree renew all day. Any other name can be somebody's files or code. */
const isIndex = ({ kind, tags }: { kind: number; tags: string[][] }): boolean => kind == 30064 && only(tags, 'd') == 'nostr-event-index';

/** The settings an app keeps for itself. */
const APP_DATA = 30078;

const canRemember = (call: Call, origin: string): boolean => {
	const what = whatOf(call);
	return what == 'key' || what == 'encrypt' || what == 'decrypt' || call.method == 'signEvent' && (LOW_RISK.has(call.event.kind) || call.event.kind == APP_DATA || isIndex(call.event) || isOwnSignIn(origin, call.event));
};

// Deletions, a wallet asked to pay, and another signer asked to sign.
const NEVER = new Set([5, 62, 23194, 24133]);

/** What an app does all day. Never what replaces or deletes something, or signs in somewhere else. */
const isUsual = (call: Call, origin: string): boolean => {
	if (call.method != 'signEvent') return true;
	const { kind } = call.event;
	if (isIndex(call.event)) return true;
	if (needsCompare(kind) || NEVER.has(kind) || kind >= 9000 && kind <= 9030 || isAddressable(kind) && kind != APP_DATA) return false;
	return kind != 27235 && kind != 24242 || isOwnSignIn(origin, call.event);
};

/** Without a secure connection anyone on the network can speak for the site, so nothing is remembered. */
const isSecure = (origin: string): boolean => /^https:\/\//.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

const LONGEST = Math.max(...DURATIONS);

/** One given in the future, or that lasts longer than any can, means that the clock was set back. */
const live = (grants: Grant[]): Grant[] => grants.filter(g => g.expires > now() && g.expires <= now() + LONGEST && (g.given ?? 0) <= now());

const isAllowed = async (origin: string, pubkey: string, call: Call): Promise<boolean> => {
	if (!isSecure(origin)) return false;
	// A note with a strange date is not what was allowed.
	if (call.method == 'signEvent' && Math.abs(call.event.created_at - now()) > 3600) return false;
	const what = whatOf(call);
	const one = canRemember(call, origin), any = isUsual(call, origin);
	return (one || any) && live(await read('grants')).some(g => g.origin == origin && g.pubkey == pubkey && (one && g.what == what || any && g.what == 'all'));
};

const allow = async (origin: string, pubkey: string, call: Call, seconds: number, all = false): Promise<void> => {
	if (!isSecure(origin) || !(all ? isUsual : canRemember)(call, origin) || !seconds || !DURATIONS.includes(seconds)) return;
	const what = all ? 'all' : whatOf(call);
	// The general one holds the others, so taking it back takes back everything but seeing the key.
	await change('grants', grants => [...live(grants).filter(g => !(g.origin == origin && g.pubkey == pubkey && (g.what == what || all && g.what != 'key'))), { origin, pubkey, what, given: now(), expires: now() + seconds }]);
};

const list = async (): Promise<Grant[]> => live(await read('grants'));

/** Takes back one permission, or all the ones of a site. */
const revoke = async (origin: unknown, pubkey?: unknown, what?: unknown): Promise<void> => {
	await change('grants', grants => live(grants).filter(g => !(g.origin == origin && (what == undefined || g.what == what && g.pubkey == pubkey))));
};

export { DURATIONS, allow, canRemember, isAllowed, isSecure, isUsual, list, revoke, whatOf };
