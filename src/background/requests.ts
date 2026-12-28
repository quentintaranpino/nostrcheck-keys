/** What pages ask for, and the one window where the person answers. */
import * as nip04 from 'nostr-tools/nip04';
import * as nip44 from 'nostr-tools/nip44';
import { finalizeEvent } from 'nostr-tools/pure';
import { compareEvents } from '../shared/diff';
import { needsCompare } from '../shared/kinds';
import { readRelays } from '../shared/lists';
import type { Call, Compare, PromptView } from '../shared/types';
import { checkCall, isObject, siteOrigin } from '../shared/validate';
import { api, now } from './api';
import { allow, canRemember, isAllowed, isSecure } from './grants';
import { openAt, remember } from './place';
import { nameOf, readLatest } from './relays';
import { note, read, recall } from './store';
import { isLocked, onLock, touch, withSecret } from './vault';

/** `incognito` is a private window. What is allowed in the others doesn't count there, or the site would know who it is. */
interface Pending { id: string; origin: string; pubkey: string; call: Call; compare: Compare | null; otherKey: boolean; incognito: boolean; port: chrome.runtime.Port; resolve: (value: unknown) => void; reject: (error: Error) => void }

const PER_SITE = 10;
const IN_TOTAL = 40;
const WAIT = 5 * 60000;
const REJECTED = 'The user rejected the request';

const queue: Pending[] = [];
// Sites that were told no several times in a row have to wait a minute.
type Refused = Record<string, { times: number; last: number; until: number }>;
let refused: Refused = {};
const remembered = recall<Refused>('refused').then(found => { refused = { ...found, ...refused }; }, () => undefined);
let prompt: chrome.runtime.Port | null = null;
let windowId: number | null = null;
let opening = false;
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
	const [first] = queue;
	if (!first) return { locked: false, waiting: 0, request: null };
	const locked = await isLocked();
	const { id, origin, call, pubkey, compare, otherKey, incognito } = first;
	const as = (await read('keys')).find(k => k.pubkey == pubkey)?.name || '';
	return { locked, waiting: queue.length, request: { id, origin, call, as, pubkey, compare, otherKey, canRemember: !incognito && isSecure(origin) && canRemember(call), sameSite: queue.filter(p => p.origin == origin).length } };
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
		const current = await readLatest(item.pubkey, [event.kind], (await read('settings')).relays, nameOf(event));
		const before = current.events.get(event.kind);
		result = current.trust(event.kind) == 'sure'
			? { state: 'ready', heard: current.heard, first: !before, older: !!before && event.created_at <= before.created_at, ahead: !!before && before.created_at > now() + 600, diff: compareEvents(event.kind, before, event) }
			: { state: 'failed', answered: current.heard.answered, asked: current.heard.asked };
	} catch { /* said as not read */ }
	item.compare = result;
	await refresh();
};

const run = async (item: Pending): Promise<void> => {
	try {
		const value = await perform(item.pubkey, item.call);
		settle(item, () => item.resolve(value));
	} catch {
		settle(item, () => item.reject(new Error('It could not be done')));
	}
};

/** Resolves what no longer needs an answer and shows the next one. */
const refresh = async (): Promise<void> => {
	if (queue.length && !await isLocked()) {
		for (const item of [...queue]) if (!item.otherKey && !item.incognito && await isAllowed(item.origin, item.pubkey, item.call)) await run(item);
		if (queue[0]) compareFirst(queue[0]);
	}
	if (!prompt) return;
	const next = await view();
	try { prompt.postMessage(next); } catch { /* it just closed */ }
	// Another request could have come while this one was looked at.
	if (!next.request && !queue.length) closeWindow();
};

const closeWindow = async (): Promise<void> => {
	const id = windowId;
	windowId = null;
	if (id == null) return;
	// Let go of it before the first wait. A request that comes while it closes goes to a new window.
	prompt = null;
	closing.add(id);
	// Firefox doesn't tell when a window moves, so its place is also read here.
	await api.windows.get(id).then(remember).catch(() => undefined);
	await api.windows.remove(id).catch(() => undefined);
	setTimeout(() => closing.delete(id), 10000);
};

const windowMoved = (moved: chrome.windows.Window): void => { if (moved.id != undefined && moved.id == windowId) remember(moved); };

const openWindow = async (): Promise<void> => {
	if (opening || windowId != null) return;
	opening = true;
	try {
		windowId = await openAt(api.runtime.getURL('prompt.html'));
	} catch {
		for (const item of [...queue]) settle(item, i => i.reject(new Error('The signing window could not be opened')));
	} finally { opening = false; }
	if (!queue.length) closeWindow();
};

const isRefused = (origin: string): boolean => (refused[origin]?.until || 0) > Date.now();

const noteRefusal = (origin: string, stop: boolean): void => {
	const recent = Object.fromEntries(Object.entries(refused).filter(([, { last }]) => Date.now() - last < 60000));
	const times = (recent[origin]?.times || 0) + 1;
	refused = { ...recent, [origin]: { times, last: Date.now(), until: stop || times >= 3 ? Date.now() + 60000 : 0 } };
	note('refused', refused);
};

const askPerson = (port: chrome.runtime.Port, origin: string, pubkey: string, call: Call, incognito: boolean, otherKey = false): Promise<unknown> => new Promise((resolve, reject) => {
	if (isRefused(origin)) { reject(new Error('Rejected too many times. Wait a minute')); return; }
	if (queue.length >= IN_TOTAL || queue.filter(p => p.origin == origin).length >= PER_SITE) { reject(new Error('Too many requests are waiting')); return; }
	const item: Pending = { id: crypto.randomUUID(), origin, pubkey, call, compare: null, otherKey, incognito, port, resolve, reject };
	queue.push(item);
	setTimeout(() => { if (queue.includes(item)) { settle(item, i => i.reject(new Error('Nobody answered the request'))); refresh(); } }, WAIT);
	if (windowId == null) openWindow();
	refresh();
});

const handle = async (port: chrome.runtime.Port, origin: string, method: unknown, params: unknown): Promise<unknown> => {
	await remembered;
	const incognito = port.sender?.tab?.incognito === true;
	const checked = checkCall(method, params, now());
	if ('error' in checked) throw new Error(checked.error);
	const { call } = checked;
	const pubkey = await read('active');
	if (!pubkey) throw new Error('There is no key in nostrcheck keys yet');
	// A site never chooses the key. One that doesn't know which is in use must not find out from
	// a quick error either, so it gets the same window and a no from the person.
	if (call.method == 'signEvent' && call.pubkey && call.pubkey != pubkey) {
		if (!incognito && await isAllowed(origin, pubkey, { method: 'getPublicKey' })) throw new Error('The event is for a key that is not the one in use');
		return askPerson(port, origin, pubkey, call, incognito, true);
	}
	if (!incognito && await isAllowed(origin, pubkey, call) && (!needsSecret(call) || !await isLocked())) {
		try { return await perform(pubkey, call); } catch { throw new Error('It could not be done'); }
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

const answerPrompt = async (message: Record<string, unknown>): Promise<void> => {
	const [item] = queue;
	if (!item || message.id != item.id) return;
	await touch();
	if (message.answer == 'retry') { item.compare = null; await refresh(); return; }
	if (message.answer == 'stop') {
		noteRefusal(item.origin, true);
		for (const other of queue.filter(p => p.origin == item.origin)) settle(other, i => i.reject(new Error(REJECTED)));
	} else if (message.answer == 'reject') {
		noteRefusal(item.origin, false);
		settle(item, i => i.reject(new Error(REJECTED)));
	} else if (message.answer == 'allow') {
		if (item.otherKey) return;
		if (needsSecret(item.call) && await isLocked()) { await refresh(); return; }
		// Never signs over something that could not be read, whatever the window says.
		if (item.call.method == 'signEvent' && needsCompare(item.call.event.kind) && item.compare?.state != 'ready') return;
		if (refused[item.origin]) { delete refused[item.origin]; note('refused', refused); }
		if (!item.incognito) await allow(item.origin, item.pubkey, item.call, Number(message.seconds) || 0);
		await run(item);
	}
	await refresh();
};

/** The window was closed without an answer. */
const rejectAll = (): void => {
	for (const origin of new Set(queue.map(p => p.origin))) noteRefusal(origin, false);
	for (const item of [...queue]) settle(item, i => i.reject(new Error(REJECTED)));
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
	port.onMessage.addListener((message: unknown) => { if (prompt == port && isObject(message) && message.answer) answerPrompt(message); });
	port.onDisconnect.addListener(() => {
		if (prompt != port) return;
		prompt = null;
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

export { dropKey, forgetRelays, pagePort, promptPort, refresh, windowClosed, windowMoved };
