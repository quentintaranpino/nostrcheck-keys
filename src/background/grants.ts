/** What each site may do without asking. Always for one key, one thing and a limited time. */
import { LOW_RISK } from '../shared/kinds';
import type { Call, Grant } from '../shared/types';
import { now } from './api';
import { change, read } from './store';

/** In seconds. Zero is only this time. */
const DURATIONS = [0, 3600, 86400, 30 * 86400];

const whatOf = (call: Call): string => {
	switch (call.method) {
		case 'getPublicKey': case 'getRelays': return 'key';
		case 'signEvent': return `kind:${call.event.kind}`;
		case 'nip04.encrypt': case 'nip44.encrypt': return 'encrypt';
		default: return 'decrypt';
	}
};

const canRemember = (call: Call): boolean => {
	const what = whatOf(call);
	return what == 'key' || what == 'encrypt' || call.method == 'signEvent' && LOW_RISK.has(call.event.kind);
};

/** Without a secure connection anyone on the network can speak for the site, so nothing is remembered. */
const isSecure = (origin: string): boolean => /^https:\/\//.test(origin) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

const LONGEST = Math.max(...DURATIONS);

/** One given in the future, or that lasts longer than any can, means that the clock was set back. */
const live = (grants: Grant[]): Grant[] => grants.filter(g => g.expires > now() && g.expires <= now() + LONGEST && (g.given ?? 0) <= now());

const isAllowed = async (origin: string, pubkey: string, call: Call): Promise<boolean> => {
	if (!isSecure(origin) || !canRemember(call)) return false;
	// A note with a strange date is not what was allowed.
	if (call.method == 'signEvent' && Math.abs(call.event.created_at - now()) > 3600) return false;
	const what = whatOf(call);
	return live(await read('grants')).some(g => g.origin == origin && g.pubkey == pubkey && g.what == what);
};

const allow = async (origin: string, pubkey: string, call: Call, seconds: number): Promise<void> => {
	if (!isSecure(origin) || !canRemember(call) || !seconds || !DURATIONS.includes(seconds)) return;
	const what = whatOf(call);
	await change('grants', grants => [...live(grants).filter(g => !(g.origin == origin && g.pubkey == pubkey && g.what == what)), { origin, pubkey, what, given: now(), expires: now() + seconds }]);
};

const list = async (): Promise<Grant[]> => live(await read('grants'));

/** Takes back one permission, or all the ones of a site. */
const revoke = async (origin: unknown, pubkey?: unknown, what?: unknown): Promise<void> => {
	await change('grants', grants => live(grants).filter(g => !(g.origin == origin && (what == undefined || g.what == what && g.pubkey == pubkey))));
};

export { DURATIONS, allow, canRemember, isAllowed, isSecure, list, revoke, whatOf };
