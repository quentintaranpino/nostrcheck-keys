/**
 * What each site got a no to without the person seeing it, and the sites that have to wait after
 * several of them. In memory, so it goes when the browser is closed.
 */
import { whatOf } from '../shared/log';
import type { Call, Silent } from '../shared/types';
import { api, now } from './api';
import { note, read, recall } from './store';

const PER_SITE = 20;
const SITES = 50;

// Sites that were told no several times in a row have to wait a minute.
// `quiet` is when the popup was only closed: what comes next waits on the icon and doesn't open it again.
type Refused = Record<string, { times: number; last: number; until: number; quiet?: boolean }>;
let refused: Refused = {};
let silent: Record<string, Silent[]> = {};
// The background can be stopped at any moment and forgets both.
const remembered = Promise.all([recall<Refused>('refused'), recall<Record<string, Silent[]>>('silent')]).then(([no, quiet]) => { refused = { ...no, ...refused }; silent = { ...quiet, ...silent }; }, () => undefined);

const isStopped = (origin: string, quiet: boolean): boolean => (refused[origin]?.until || 0) > Date.now() && !!refused[origin].quiet == quiet;

/** The person pressed something on the page after the last no, so this time it is them who ask. */
const isPressed = (origin: string, pressed: number): boolean => pressed > (refused[origin]?.last || 0) && pressed <= Date.now();

const noteRefusal = (origin: string, stop: boolean, quiet = false): void => {
	const recent = Object.fromEntries(Object.entries(refused).filter(([, { last }]) => Date.now() - last < 60000));
	const times = (recent[origin]?.times || 0) + 1;
	refused = { ...recent, [origin]: { times, last: Date.now(), until: stop || times >= 3 ? Date.now() + 60000 : 0, quiet } };
	note('refused', refused);
};

const resume = async (origin: string): Promise<void> => {
	await remembered;
	if (!refused[origin]) return;
	delete refused[origin];
	await note('refused', refused);
};

/** An exclamation mark on the icon, only in that tab. The browser takes it away when the page changes. */
const markTab = (tabId: number | undefined, on: boolean): void => {
	if (tabId != undefined) api.action?.setBadgeText({ tabId, text: on ? '!' : null as never })?.catch(() => undefined);
};

/** The same thing again only adds to the count. */
const keepSilent = async (origin: string, why: Silent['why'], call: Call | null): Promise<void> => {
	if (!(await read('settings')).history) return;
	const { what, kind } = call ? whatOf(call) : { what: '' as const, kind: -1 };
	const mine = silent[origin] || [];
	const same = mine.find(entry => entry.why == why && entry.what == what && entry.kind == kind);
	const { [origin]: _, ...others } = silent;
	silent = Object.fromEntries([[origin, [{ why, what, kind, at: now(), times: (same?.times || 0) + 1 }, ...mine.filter(entry => entry != same)].slice(0, PER_SITE)], ...Object.entries(others)].slice(0, SITES));
	await note('silent', silent);
};

const silentOf = async (origin: string): Promise<Silent[]> => { await remembered; return silent[origin] || []; };
const silentSites = async (): Promise<string[]> => { await remembered; return Object.keys(silent); };
const isPaused = async (origin: string): Promise<boolean> => { await remembered; return isStopped(origin, false); };

/** Of one site, or of all. */
const forgetSilent = async (origin?: string): Promise<void> => {
	await remembered;
	if (origin) { delete silent[origin]; delete refused[origin]; } else { silent = {}; refused = {}; }
	await Promise.all([note('silent', silent), note('refused', refused)]);
};

export { forgetSilent, isPaused, isPressed, isStopped, keepSilent, markTab, noteRefusal, remembered, resume, silentOf, silentSites };
