/** The identity panel, and changing the relay and file server lists from it. */
import { finalizeEvent } from 'nostr-tools/pure';
import { compareEvents, isSame } from '../shared/diff';
import { isPublic, isRelayUrl, isServerUrl, nextInbox, nextRelayList, nextServers, normUrl, readProfile, readRelays, readServers, type Next } from '../shared/lists';
import { plain } from '../shared/text';
import type { Identity, NostrEvent, Published, RelayEntry, Review, ReviewPart } from '../shared/types';
import { isObject } from '../shared/validate';
import { now } from './api';
import { publish, readLatest, type Current } from './relays';
import { read } from './store';
import { withSecret } from './vault';

const LISTS = [10002, 10050, 10063];
const NOT_SURE = 'Not enough of your relays answered, so nothing was changed. Try again in a moment.';

interface Plan { token: string; pubkey: string; until: number; parts: { kind: number; next: Next; before?: NostrEvent }[]; relays: string[] }
let plan: Plan | null = null;

const activeKey = async (): Promise<string> => {
	const pubkey = await read('active');
	if (!pubkey) throw new Error('There are no keys yet.');
	return pubkey;
};

const load = async (): Promise<Identity> => {
	const current = await readLatest(await activeKey(), [0, ...LISTS], (await read('settings')).relays);
	const { events, own, answered } = current;
	const profile = readProfile(events.get(0));
	return {
		sure: current.sure, answered: answered.length, asked: current.asked.length,
		ownAsked: own.length, ownAnswered: own.filter(url => answered.includes(url)).length,
		name: plain(profile.name, 60), address: plain(profile.address, 200), picture: profile.picture,
		relays: readRelays(events.get(10002), events.get(10050)), servers: readServers(events.get(10063)),
		versions: Object.fromEntries([...events].map(([kind, event]) => [kind, event.id])),
	};
};

const readEntries = (value: unknown): RelayEntry[] => (Array.isArray(value) ? value : []).slice(0, 50).filter(isObject).filter(r => isRelayUrl(r.url))
	.map(r => ({ url: normUrl(r.url as string), read: r.read === true, write: r.write === true, inbox: r.inbox === true }));

const plans = (what: string, input: Record<string, unknown>, current: Current): Plan['parts'] => {
	const part = (kind: number, next: Next) => ({ kind, next, before: current.events.get(kind) });
	if (what == 'servers') {
		const servers = [...new Set((Array.isArray(input.servers) ? input.servers : []).filter(isServerUrl))].slice(0, 50);
		if (!servers.length) throw new Error('Keep at least one file server.');
		return [part(10063, nextServers(current.events.get(10063), servers))];
	}
	const relays = readEntries(input.relays);
	if (!relays.some(r => r.read || r.write)) throw new Error('Keep at least one relay to read from or write to.');
	return [part(10002, nextRelayList(current.events.get(10002), relays)), part(10050, nextInbox(current.events.get(10050), relays))];
};

/** Reads the lists again and works out what would change. Publishes nothing. */
const review = async (what: string, input: Record<string, unknown>): Promise<Review> => {
	const pubkey = await activeKey();
	const kinds = what == 'servers' ? [10063] : [10002, 10050];
	const current = await readLatest(pubkey, kinds, (await read('settings')).relays);
	if (!current.sure) throw new Error(NOT_SURE);
	const versions = isObject(input.versions) ? input.versions : {};
	if (kinds.some(kind => (current.events.get(kind)?.id || '') != (versions[kind] || ''))) throw new Error('Your list changed in another app. Load it again before you change it.');
	const parts = plans(what, input, current);
	const review: ReviewPart[] = [];
	const changed = parts.filter(({ kind, next, before }) => {
		const diff = compareEvents(kind, before, next);
		// The order of file servers matters, and a diff by entry doesn't see it.
		const moved = kind == 10063 && !!before && isSame(diff) && readServers(before).join() != readServers({ ...before, ...next }).join();
		if (isSame(diff) && !moved) return false;
		if (moved) diff.items = [{ sign: '~', label: readServers({ ...before!, ...next })[0], detail: 'New order. Apps upload to the first one' }];
		review.push({ kind, first: !before, diff });
		return true;
	});
	if (!changed.length) throw new Error('Nothing has changed.');
	// Only what is new is checked, so an old entry never blocks a change.
	const local = review.flatMap(p => p.diff.items).find(i => i.sign == '+' && /^(wss?|https?):/.test(i.label) && !isPublic(i.label));
	if (local) throw new Error(`${local.label} only works on this computer or network, so it can't go on a public list.`);
	const written = what == 'relays' ? readEntries(input.relays).filter(r => r.write).map(r => r.url) : [];
	plan = { token: crypto.randomUUID(), pubkey, until: Date.now() + 120000, parts: changed, relays: [...new Set([...written, ...current.relays])] };
	return { token: plan.token, parts: review, answered: current.answered.length, asked: current.asked.length };
};

/** Signs and publishes what was just reviewed. */
const publishPlan = async (token: unknown): Promise<Published[]> => {
	const chosen = plan;
	plan = null;
	if (!chosen || chosen.token != token || chosen.until < Date.now() || chosen.pubkey != await activeKey()) throw new Error('Too much time has passed. Review the change again.');
	const results: Published[] = [];
	for (const { kind, next, before } of chosen.parts) {
		const { id, pubkey, created_at, tags, content, sig } = await withSecret(chosen.pubkey, secret => finalizeEvent({ kind, ...next, created_at: Math.max(now(), (before?.created_at || 0) + 1) }, secret));
		results.push({ kind, ...await publish(chosen.relays, { id, pubkey, created_at, kind, tags, content, sig }) });
	}
	if (!results.some(r => r.accepted)) throw new Error('No relay accepted the change. Nothing was changed.');
	return results;
};

export { load, publishPlan, review };
