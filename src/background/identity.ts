/** The identity panel, and changing the relay and file server lists from it. */
import { finalizeEvent } from 'nostr-tools/pure';
import { compareEvents, isSame } from '../shared/diff';
import { isPublic, isRelayUrl, isServerUrl, nextInbox, nextRelayList, nextServers, normUrl, readProfile, readRelays, readServers, type Next } from '../shared/lists';
import { plain } from '../shared/text';
import type { Identity, NostrEvent, Published, RelayEntry, Review, ReviewPart } from '../shared/types';
import { isObject } from '../shared/validate';
import { now } from './api';
import { publish, readLatest, type Current } from './relays';
import { note, read, recall } from './store';
import { withSecret } from './vault';

const LISTS = [10002, 10050, 10063];
// Further than this, the date of a copy is not a clock that is a little off.
const AHEAD = 600;
const NOT_SURE = 'Not enough relays answered, so nothing was changed. Try again in a moment.';

// Kept in the session, because someone can take longer to read it than the background stays awake.
interface Plan { token: string; pubkey: string; until: number; parts: { kind: number; next: Next; before?: NostrEvent }[]; relays: string[] }
let taken = '';

const activeKey = async (): Promise<string> => {
	const pubkey = await read('active');
	if (!pubkey) throw new Error('There are no keys yet.');
	return pubkey;
};

const load = async (): Promise<Identity> => {
	const current = await readLatest(await activeKey(), [0, ...LISTS], (await read('settings')).relays);
	const { events, heard, quiet, trust } = current;
	const profile = readProfile(events.get(0));
	return {
		sure: trust(0, ...LISTS) == 'sure', trust: { relays: trust(10002, 10050), servers: trust(10063) }, quiet,
		answered: heard.answered, asked: heard.asked, ownAsked: heard.ownAsked, ownAnswered: heard.ownAnswered,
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
	const trust = current.trust(...kinds);
	// With the relays of the person silent, only the person can decide to go on. Dead relays could never be taken off otherwise.
	if (trust == 'no' || trust == 'partly' && input.accepted !== true) throw new Error(NOT_SURE);
	const versions = isObject(input.versions) ? input.versions : {};
	if (kinds.some(kind => (current.events.get(kind)?.id || '') != (versions[kind] || ''))) throw new Error('Your list changed in another app. Load it again before you change it.');
	const parts = plans(what, input, current);
	const review: ReviewPart[] = [];
	const changed = parts.filter(({ kind, next, before }) => {
		const diff = compareEvents(kind, before, next);
		if (isSame(diff)) return false;
		review.push({ kind, first: !before, ahead: !!before && before.created_at > now() + AHEAD, diff });
		return true;
	});
	if (!changed.length) throw new Error('Nothing has changed.');
	// Only what is new is checked, so an old entry never blocks a change.
	const local = review.flatMap(p => p.diff.items).find(i => i.sign == '+' && /^(wss?|https?):/.test(i.label) && !isPublic(i.label));
	if (local) throw new Error(`${local.label} only works on this computer or network, so it can't go on a public list.`);
	const written = what == 'relays' ? readEntries(input.relays).filter(r => r.write).map(r => r.url) : [];
	const plan: Plan = { token: crypto.randomUUID(), pubkey, until: Date.now() + 120000, parts: changed, relays: [...new Set([...written, ...current.relays])] };
	await note('plan', plan);
	return { token: plan.token, parts: review, heard: current.heard };
};

/** Signs and publishes what was just reviewed. */
const publishPlan = async (token: unknown): Promise<Published[]> => {
	const chosen = await recall<Plan | null>('plan');
	if (!chosen || taken == chosen.token || chosen.token != token || chosen.until < Date.now() || chosen.pubkey != await activeKey()) throw new Error('Too much time has passed. Review the change again.');
	taken = chosen.token;
	await note('plan', null);
	const results: Published[] = [];
	for (const { kind, next, before } of chosen.parts) {
		const { id, pubkey, created_at, tags, content, sig } = await withSecret(chosen.pubkey, secret => finalizeEvent({ kind, ...next, created_at: Math.max(now(), (before?.created_at || 0) + 1) }, secret));
		results.push({ kind, ...await publish(chosen.relays, { id, pubkey, created_at, kind, tags, content, sig }) });
	}
	if (!results.some(r => r.accepted)) throw new Error('No relay confirmed the change. One that was slow could still have taken it, so look at your list again in a moment.');
	return results;
};

export { load, publishPlan, review };
