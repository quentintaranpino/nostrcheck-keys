/** What the popup says about a site, and which key it gets. */
import { t } from '../shared/i18n';
import type { SiteRow, SiteView } from '../shared/types';
import { list, revoke } from './grants';
import { forgetOrigin, history } from './history';
import { forgetSilent, isPaused, resume, silentOf, silentSites } from './silent';
import { change, read } from './store';
import { find } from './vault';

const originOf = (value: unknown): string => {
	try {
		const { origin, protocol } = new URL(String(value));
		if (protocol == 'https:' || protocol == 'http:') return origin;
	} catch { /* said below */ }
	throw new Error(t('error.site'));
};

const without = (sites: Record<string, string>, origin: string): Record<string, string> => Object.fromEntries(Object.entries(sites).filter(([name]) => name != origin));

/** The key chosen for this site, or the main one. */
const keyFor = async (origin: string): Promise<string> => {
	const chosen = (await read('sites'))[origin];
	return chosen && (await read('keys')).some(key => key.pubkey == chosen) ? chosen : read('active');
};

const view = async (input: unknown): Promise<SiteView> => {
	const origin = originOf(input);
	const pubkey = await keyFor(origin);
	const grants = (await list()).filter(grant => grant.origin == origin);
	const signed = await history(origin);
	const knows = grants.some(grant => grant.pubkey == pubkey) || signed.some(entry => entry.pubkey == pubkey && entry.how != 'no');
	return { origin, pubkey, chosen: !!(await read('sites'))[origin], knows, grants, signed, paused: await isPaused(origin), silent: await silentOf(origin) };
};

/** It can ask again without waiting. */
const wake = (input: unknown): Promise<void> => resume(originOf(input));

const choose = async (input: unknown, pubkey: unknown): Promise<void> => {
	const origin = originOf(input);
	const key = await find(pubkey);
	// Back to the main key on a site that never used one, so there is nothing to keep.
	const { grants, signed } = await view(origin), back = key.pubkey == await read('active') && !grants.length && !signed.length;
	await change('sites', sites => back ? without(sites, origin) : { ...sites, [origin]: key.pubkey });
};

// The general permission holds all the others.
const weightOf = ({ free, sees }: SiteRow): number => (free.includes('all') ? 1000 : free.length) + (sees ? 0.5 : 0);

/** First the ones that can do more, and of those the ones used more. */
const all = async (): Promise<SiteRow[]> => {
	const grants = await list(), sites = await read('sites'), signed = await history();
	const origins = [...new Set([...grants.map(grant => grant.origin), ...Object.keys(sites), ...signed.map(entry => entry.origin), ...await silentSites()])].sort();
	const rows = await Promise.all(origins.map(async origin => ({ origin, pubkey: await keyFor(origin), free: grants.filter(grant => grant.origin == origin && grant.what != 'key').map(grant => grant.what), sees: grants.some(grant => grant.origin == origin && grant.what == 'key'), last: signed.find(entry => entry.origin == origin)?.at || 0, uses: signed.reduce((sum, entry) => sum + (entry.origin == origin && entry.how != 'no' ? entry.times : 0), 0), paused: await isPaused(origin) })));
	return rows.sort((a, b) => weightOf(b) - weightOf(a) || b.uses - a.uses || b.last - a.last);
};

const forget = async (input: unknown): Promise<void> => {
	const origin = originOf(input);
	await revoke(origin);
	await change('sites', sites => without(sites, origin));
	await forgetOrigin(origin);
	await forgetSilent(origin);
};

export { all, choose, forget, keyFor, view, wake };
