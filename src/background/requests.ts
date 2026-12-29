/** What pages ask for, and the one window where the person answers. */
import * as nip04 from 'nostr-tools/nip04';
import * as nip44 from 'nostr-tools/nip44';
import { finalizeEvent } from 'nostr-tools/pure';
import { namedIn } from '../shared/describe';
import { compareEvents } from '../shared/diff';
import { needsCompare } from '../shared/kinds';
import { readRelays } from '../shared/lists';
import type { Call, Compare, PromptView } from '../shared/types';
import { checkCall, isObject, siteOrigin } from '../shared/validate';
import { api, now } from './api';
import { allow, canRemember, isAllowed, isSecure, isUsual } from './grants';
import { openAt, remember } from './place';
import { record } from './history';
import { nameOf, readLatest, readNames } from './relays';
import { choose, keyFor } from './sites';
import { loadLanguage, note, read, recall } from './store';
import { colored, isLocked, onLock, touch, withSecret } from './vault';

/** `from` is the key the site had until now, when it asks for another one of the person. `names` is null until they are asked for.
 * `incognito` is a private window. What is allowed in the others doesn't count there, or the site would know who it is. */
interface Pending { id: string; origin: string; pubkey: string; call: Call; compare: Compare | null; otherKey: boolean; from: string; names: Record<string, string> | null; incognito: boolean; port: chrome.runtime.Port; resolve: (value: unknown) => void; reject: (error: Error) => void }

// An app that opens its messages asks for all of them at once.
const PER_SITE = 200;
const IN_TOTAL = 400;
const WAIT = 5 * 60000;
// The popup of the toolbar closes with a click anywhere else, which is not an answer.
const COME_BACK = 60000;
const APPEAR = 3000;
const TRIES = 8;
const REJECTED = 'The user rejected the request';

const queue: Pending[] = [];
// Sites that were told no several times in a row have to wait a minute.
// `quiet` is when the popup was only closed: what comes next waits on the icon and doesn't open it again.
type Refused = Record<string, { times: number; last: number; until: number; quiet?: boolean }>;
let refused: Refused = {};
const remembered = recall<Refused>('refused').then(found => { refused = { ...found, ...refused }; }, () => undefined);
let prompt: chrome.runtime.Port | null = null;
let windowId: number | null = null;
let opening = false;
let inPopup = false;
let left: ReturnType<typeof setTimeout> | undefined;
let arrived: (() => void) | null = null;
// A window that is closing can still connect or say goodbye, and has no say in what comes next.
const closing = new Set<number>();

const relayCache = new Map<string, { at: number; value: Record<string, { read: boolean; write: boolean }> }>();
const forgetRelays = (): void => relayCache.clear();
const relaysOf = async (pubkey: string): Promise<Record<string, { read: boolean; write: boolean }>> => {
	const known = relayCache.get(pubkey);
	if (known && Date.now() - known.at < 300000) return known.value;
	const { events, trust } = await readLatest(pubkey, [10002], (await read('settings')).relays);
	const isSure = trust(10002) == 'sure';
	// An empty answer would tell the site that there are no relays.
	if (!isSure && !events.has(10002)) throw new Error('The relays could not be read');
	const value = Object.fromEntries(readRelays(events.get(10002)).map(r => [r.url, { read: r.read, write: r.write }]));
	if (isSure) relayCache.set(pubkey, { at: Date.now(), value });
	return value;
};

const perform = async (pubkey: string, call: Call): Promise<unknown> => {
	switch (call.method) {
		case 'getPublicKey': return pubkey;
		case 'getRelays': return relaysOf(pubkey);
		case 'signEvent': return withSecret(pubkey, secret => {
			const { id, created_at, kind, tags, content, sig } = finalizeEvent(call.event, secret);
			return { id, pubkey, created_at, kind, tags, content, sig };
		});
		case 'nip04.encrypt': return withSecret(pubkey, secret => nip04.encrypt(secret, call.peer, call.text));
		case 'nip04.decrypt': return withSecret(pubkey, secret => nip04.decrypt(secret, call.peer, call.text));
		case 'nip44.encrypt':
		case 'nip44.decrypt': return withSecret(pubkey, secret => {
			const shared = nip44.v2.utils.getConversationKey(secret, call.peer);
			try { return call.method == 'nip44.encrypt' ? nip44.v2.encrypt(call.text, shared) : nip44.v2.decrypt(call.text, shared); } finally { shared.fill(0); }
		});
	}
};

/** Only these two are public, so they don't need the vault open. */
const needsSecret = (call: Call): boolean => call.method != 'getPublicKey' && call.method != 'getRelays';

const view = async (): Promise<PromptView> => {
	const language = await loadLanguage();
	const [first] = queue;
	if (!first) return { language, locked: false, waiting: 0, request: null };
	const locked = await isLocked();
	const { id, origin, call, pubkey, compare, otherKey, from, names, incognito } = first;
	const keys = colored(await read('keys'));
	const key = keys.find(k => k.pubkey == pubkey);
	return { language, locked, waiting: queue.length, request: { id, origin, call, as: key?.name || '', color: key?.color || 0, picture: locked ? '' : (await read('faces'))[pubkey]?.small || '', pubkey, compare, otherKey, from: from && keys.find(k => k.pubkey == from)?.name || '', names: names || {}, canRemember: !incognito && isSecure(origin) && canRemember(call, origin), canAll: !incognito && isSecure(origin) && isUsual(call, origin), sameSite: queue.filter(p => p.origin == origin).length } };
};

const settle = (item: Pending, how: (item: Pending) => void): void => {
	const at = queue.indexOf(item);
	if (at < 0) return;
	queue.splice(at, 1);
	how(item);
};

/** Reads the current copy of what a request would replace. */
const compareFirst = async (item: Pending): Promise<void> => {
	if (item.call.method != 'signEvent' || !needsCompare(item.call.event.kind) || item.compare || item.otherKey) return;
	const { event } = item.call;
	item.compare = { state: 'reading' };
	let result: Compare = { state: 'failed', answered: 0, asked: 0 };
	try {
		await loadLanguage();
		const current = await readLatest(item.pubkey, [event.kind], (await read('settings')).relays, nameOf(event));
		const before = current.events.get(event.kind);
		result = current.trust(event.kind) == 'sure'
			? { state: 'ready', heard: current.heard, first: !before, older: !!before && event.created_at <= before.created_at, ahead: !!before && before.created_at > now() + 600, diff: compareEvents(event.kind, before, event) }
			: { state: 'failed', answered: current.heard.answered, asked: current.heard.asked };
	} catch { /* said as not read */ }
	item.compare = result;
	await refresh();
};

/** Who the event is for, by name. Never of private messages, and not in a private window. */
const nameFirst = async (item: Pending): Promise<void> => {
	if (item.names || item.incognito) return;
	item.names = {};
	const people = namedIn(item.call);
	if (!people.length) return;
	try { item.names = await readNames(people, (await read('settings')).relays); } catch { return; }
	if (Object.keys(item.names).length && queue[0] == item) await refresh();
};

/** Private windows leave no trace. */
const write = (item: Pending, how: 'asked' | 'free' | 'no'): void => { if (!item.incognito) record(item.pubkey, item.origin, item.call, how, item.compare); };

const run = async (item: Pending, how: 'asked' | 'free'): Promise<void> => {
	try {
		const value = await perform(item.pubkey, item.call);
		write(item, how);
		settle(item, () => item.resolve(value));
	} catch {
		settle(item, () => item.reject(new Error('It could not be done')));
	}
};

/** Resolves what no longer needs an answer and shows the next one. */
const refresh = async (): Promise<void> => {
	if (queue.length && !await isLocked()) {
		for (const item of [...queue]) if (!item.otherKey && !item.from && !item.incognito && await isAllowed(item.origin, item.pubkey, item.call)) await run(item, 'free');
		if (queue[0]) { compareFirst(queue[0]); nameFirst(queue[0]); }
	}
	showWaiting();
	if (!prompt) { if (!queue.length && !opening) ownPopup(); return; }
	const next = await view();
	try { prompt.postMessage(next); } catch { /* it just closed */ }
	// Another request could have come while this one was looked at.
	if (!next.request && !queue.length) closePrompt();
};

/** The number on the icon, when something waits and nobody is looking at it. */
const showWaiting = (): void => { api.action?.setBadgeText({ text: queue.length && !prompt ? String(queue.length) : '' })?.catch(() => undefined); };

const setPopup = async (popup: string): Promise<void> => { await api.action?.setPopup({ popup })?.catch(() => undefined); };
/** The icon opens the usual popup again. */
const ownPopup = (): Promise<void> => setPopup('popup.html');

const closePrompt = async (): Promise<void> => {
	const id = windowId;
	const open = prompt;
	windowId = null;
	// Let go of it before the first wait. A request that comes while it closes goes to a new window.
	prompt = null;
	ownPopup();
	if (id == null) { open?.disconnect(); return; }
	closing.add(id);
	// Firefox doesn't tell when a window moves, so its place is also read here.
	await api.windows.get(id).then(remember).catch(() => undefined);
	await api.windows.remove(id).catch(() => undefined);
	setTimeout(() => closing.delete(id), 10000);
};

const windowMoved = (moved: chrome.windows.Window): void => { if (moved.id != undefined && moved.id == windowId) remember(moved); };

/** The popup of the extension is already open and nothing is being typed in it, so it becomes the one that asks. */
const takeOver = async (): Promise<boolean> => {
	const answer = Promise.resolve(api.runtime.sendMessage({ event: 'ask' })).catch(() => false);
	return await Promise.race([answer, new Promise(resolve => setTimeout(() => resolve(false), 250))]) === true;
};

/** Shows the request in the popup of the toolbar. Not every browser lets it, and never with its window behind another. */
const openInside = async (where?: number): Promise<boolean> => {
	if ((await read('settings')).ask == 'window' || !api.action?.openPopup) return false;
	await setPopup('prompt.html?popup');
	const shown = new Promise<boolean>(resolve => { arrived = () => resolve(true); setTimeout(() => resolve(false), APPEAR); });
	const show = (): Promise<void> => api.action.openPopup(where == undefined ? undefined : { windowId: where });
	try {
		// The one before can still be closing, and the browser takes one at a time.
		for (let i = 1; !await takeOver(); i++) {
			try { await show(); break; } catch (error) {
				if (prompt || !queue.length) return true;
				if (i == TRIES) throw error;
				await new Promise(resolve => setTimeout(resolve, 200));
			}
		}
		if (await shown || prompt) return true;
	} catch { /* a window, then */ }
	await ownPopup();
	return false;
};

const openPrompt = async (where?: number): Promise<void> => {
	if (opening || windowId != null || prompt) return;
	opening = true;
	try {
		if (!await openInside(where) && queue.length && !prompt) windowId = await openAt(api.runtime.getURL('prompt.html'));
	} catch {
		for (const item of [...queue]) settle(item, i => i.reject(new Error('The signing window could not be opened')));
	} finally { opening = false; arrived = null; }
	if (!queue.length) closePrompt();
};

const isStopped = (origin: string, quiet: boolean): boolean => (refused[origin]?.until || 0) > Date.now() && !!refused[origin].quiet == quiet;

const noteRefusal = (origin: string, stop: boolean, quiet = false): void => {
	const recent = Object.fromEntries(Object.entries(refused).filter(([, { last }]) => Date.now() - last < 60000));
	const times = (recent[origin]?.times || 0) + 1;
	refused = { ...recent, [origin]: { times, last: Date.now(), until: stop || times >= 3 ? Date.now() + 60000 : 0, quiet } };
	note('refused', refused);
};

const askPerson = (port: chrome.runtime.Port, origin: string, pubkey: string, call: Call, incognito: boolean, { otherKey = false, from = '' } = {}): Promise<unknown> => new Promise((resolve, reject) => {
	if (isStopped(origin, false)) { reject(new Error('Rejected too many times. Wait a minute')); return; }
	if (queue.length >= IN_TOTAL || queue.filter(p => p.origin == origin).length >= PER_SITE) { reject(new Error('Too many requests are waiting')); return; }
	const windowOf = port.sender?.tab?.windowId;
	const item: Pending = { id: crypto.randomUUID(), origin, pubkey, call, compare: null, otherKey, from, names: null, incognito, port, resolve, reject };
	queue.push(item);
	setTimeout(() => { if (queue.includes(item)) { settle(item, i => i.reject(new Error('Nobody answered the request'))); refresh(); } }, WAIT);
	if (isStopped(origin, true) && !prompt) waitOnIcon(); else openPrompt(windowOf);
	refresh();
});

const handle = async (port: chrome.runtime.Port, origin: string, method: unknown, params: unknown): Promise<unknown> => {
	await remembered;
	const incognito = port.sender?.tab?.incognito === true;
	const checked = checkCall(method, params, now());
	if ('error' in checked) throw new Error(checked.error);
	const { call } = checked;
	let pubkey = await keyFor(origin);
	if (!pubkey) throw new Error('There is no key in nostrcheck keys yet');
	// The person changed of account in the site. It only goes from one key to another by itself when it was
	// allowed to see both. Any other key gets the same window, so the site can't tell which ones are here.
	if (call.method == 'signEvent' && call.pubkey && call.pubkey != pubkey) {
		if (!(await read('keys')).some(key => key.pubkey == call.pubkey)) return askPerson(port, origin, pubkey, call, incognito, { otherKey: true });
		if (incognito || !await isAllowed(origin, call.pubkey, { method: 'getPublicKey' })) return askPerson(port, origin, call.pubkey, call, incognito, { from: pubkey });
		pubkey = call.pubkey;
		await choose(origin, pubkey);
	}
	if (!incognito && await isAllowed(origin, pubkey, call) && (!needsSecret(call) || !await isLocked())) {
		try {
			const value = await perform(pubkey, call);
			if (needsSecret(call)) record(pubkey, origin, call, 'free');
			return value;
		} catch { throw new Error('It could not be done'); }
	}
	return askPerson(port, origin, pubkey, call, incognito);
};

/** The bridge of a web page. */
const pagePort = (port: chrome.runtime.Port): void => {
	const origin = siteOrigin(port.sender, api.runtime.id);
	if (!origin) { port.disconnect(); return; }
	port.onMessage.addListener((message: unknown) => {
		if (!isObject(message) || typeof message.id != 'string' || message.id.length > 64) return;
		const { id } = message;
		const answer = (body: object): void => { try { port.postMessage({ id, ...body }); } catch { /* the page is gone */ } };
		handle(port, origin, message.method, message.params).then(result => answer({ result }), error => answer({ error: error instanceof Error ? error.message : 'It could not be done' }));
	});
	port.onDisconnect.addListener(() => {
		const gone = queue.filter(p => p.port == port);
		for (const item of gone) settle(item, i => i.reject(new Error('The page is gone')));
		if (gone.length) refresh();
	});
};

/** The site stays with the key it asked for, and can see it as it could see the one before. */
const follow = async ({ origin, pubkey, from }: Pending): Promise<void> => {
	await choose(origin, pubkey);
	if (await isAllowed(origin, from, { method: 'getPublicKey' })) await allow(origin, pubkey, { method: 'getPublicKey' }, 30 * 86400);
	for (const other of queue) if (other.origin == origin && other.pubkey == pubkey && !other.incognito) other.from = '';
};

const answerPrompt = async (message: Record<string, unknown>): Promise<void> => {
	const [item] = queue;
	if (!item || message.id != item.id) return;
	await touch();
	if (message.answer == 'retry') { item.compare = null; await refresh(); return; }
	if (message.answer == 'stop') {
		noteRefusal(item.origin, true);
		for (const other of queue.filter(p => p.origin == item.origin)) settle(other, i => { write(i, 'no'); i.reject(new Error(REJECTED)); });
	} else if (message.answer == 'reject') {
		noteRefusal(item.origin, false);
		settle(item, i => { write(i, 'no'); i.reject(new Error(REJECTED)); });
	} else if (message.answer == 'allow') {
		if (item.otherKey) return;
		if (needsSecret(item.call) && await isLocked()) { await refresh(); return; }
		// Never signs over something that could not be read, whatever the window says.
		if (item.call.method == 'signEvent' && needsCompare(item.call.event.kind) && item.compare?.state != 'ready') return;
		if (refused[item.origin]) { delete refused[item.origin]; note('refused', refused); }
		if (item.from && !item.incognito) await follow(item);
		if (!item.incognito) await allow(item.origin, item.pubkey, item.call, Number(message.seconds) || 0, message.all === true);
		await run(item, 'asked');
	}
	await refresh();
};

/** The window was closed without an answer. */
const rejectAll = (): void => {
	for (const origin of new Set(queue.map(p => p.origin))) noteRefusal(origin, false);
	for (const item of [...queue]) settle(item, i => { write(i, 'no'); i.reject(new Error(REJECTED)); });
};

/** What waits stays on the icon for a minute, with its number on it. */
const waitOnIcon = (): void => {
	setPopup('prompt.html?popup');
	showWaiting();
	// The browser stops a background that does nothing, and what waits would go with it.
	const awake = setInterval(() => { if (queue.length && !prompt) api.runtime.getPlatformInfo?.(); else clearInterval(awake); }, 20000);
	clearTimeout(left);
	left = setTimeout(() => {
		if (prompt) return;
		for (const item of [...queue]) settle(item, i => i.reject(new Error('Nobody answered the request')));
		refresh();
	}, COME_BACK);
};

/** The popup went away with things still waiting. */
const popupLeft = (): void => {
	const [first] = queue;
	if (!first) { ownPopup(); return; }
	noteRefusal(first.origin, false, true);
	waitOnIcon();
};

const windowClosed = (id: number): void => {
	if (id != windowId) return;
	windowId = null;
	rejectAll();
};

/** The signing window. Its messages also keep the background awake while someone decides. */
const promptPort = (port: chrome.runtime.Port): void => {
	const own = port.sender?.tab?.windowId;
	if (own != undefined && closing.has(own)) { port.disconnect(); return; }
	prompt?.disconnect();
	prompt = port;
	inPopup = own == undefined;
	clearTimeout(left);
	arrived?.();
	port.onMessage.addListener((message: unknown) => { if (prompt == port && isObject(message) && message.answer) answerPrompt(message); });
	port.onDisconnect.addListener(() => {
		if (prompt != port) return;
		prompt = null;
		if (inPopup) { popupLeft(); return; }
		windowId = null;
		rejectAll();
	});
	refresh();
};

/** Requests for a key that was removed. */
const dropKey = async (pubkey: unknown): Promise<void> => {
	for (const item of queue.filter(p => p.pubkey == pubkey)) settle(item, i => i.reject(new Error(REJECTED)));
	await refresh();
};

onLock.add(() => { refresh(); });

export { dropKey, forgetRelays, ownPopup, pagePort, promptPort, refresh, windowClosed, windowMoved };
