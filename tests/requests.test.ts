import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { PromptView } from '../src/shared/types';

type Listener = (message: unknown) => void;
const wait = (ms = 20): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

/** One end of a port, with what the background sent to it. */
const openPort = (sender: object = {}) => {
	const onMessage: Listener[] = [], onDisconnect: (() => void)[] = [];
	const got: { id?: string; result?: unknown; error?: string }[] = [];
	let closed = false;
	const port = {
		sender, disconnect: vi.fn(),
		postMessage: (message: object) => { if (closed) throw new Error('closed'); got.push(message); },
		onMessage: { addListener: (run: Listener) => onMessage.push(run) },
		onDisconnect: { addListener: (run: () => void) => onDisconnect.push(run) },
	};
	return { port: port as never, mock: port, got, say: (message: object) => onMessage.forEach(run => run(message)), close: () => { closed = true; onDisconnect.forEach(run => run()); } };
};
const page = (origin = 'https://a.example', incognito = false) => openPort({ id: 'own-id', origin, url: origin, frameId: 0, tab: { incognito } });

let mod: typeof import('../src/background/requests');
let vault: typeof import('../src/background/vault');
let created = 0;
beforeEach(async () => {
	vi.resetModules();
	created = 0;
	vi.spyOn(chrome.windows, 'create').mockImplementation((async () => ({ id: ++created })) as never);
	mod = await import('../src/background/requests');
	vault = await import('../src/background/vault');
	await vault.create('Test', 'a password for tests');
});
afterEach(() => { vi.restoreAllMocks(); });

const prompt = (windowId: number) => { const opened = openPort({ tab: { windowId } }); mod.promptPort(opened.port); return opened; };
const shown = (window: { got: object[] }) => (window.got as PromptView[]).filter(view => view.request).slice(-1)[0]?.request;

test('a request that comes while the window closes is not rejected', async () => {
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '1', method: 'getPublicKey' });
	await wait();
	const first = prompt(1);
	await wait();
	// The browser takes a moment to close it, and only then says that its port is gone.
	vi.spyOn(chrome.windows, 'remove').mockImplementation((async () => { await wait(60); first.close(); }) as never);
	first.say({ id: shown(first)!.id, answer: 'allow', seconds: 0 });
	await wait(30);
	expect(site.got).toMatchObject([{ id: '1', result: expect.any(String) }]);
	site.say({ id: '2', method: 'signEvent', params: [{ kind: 1, content: 'x', tags: [] }] });
	await wait(100);
	expect(site.got).toHaveLength(1);
	expect(created).toBe(2);
	const second = prompt(2);
	await wait();
	second.say({ id: shown(second)!.id, answer: 'allow', seconds: 0 });
	await wait(50);
	expect(site.got[1]).toMatchObject({ id: '2', result: { kind: 1, content: 'x' } });
});

test('closing the window is still a no to all that waits', async () => {
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '1', method: 'getPublicKey' });
	await wait();
	prompt(1).close();
	await wait();
	expect(site.got).toMatchObject([{ id: '1', error: 'The user rejected the request' }]);
});

test('a site that was told no three times waits, also after the background was stopped', async () => {
	const ask = async (id: string) => {
		const site = page(); mod.pagePort(site.port);
		site.say({ id, method: 'getPublicKey' });
		await wait();
		return site;
	};
	for (const id of ['1', '2', '3']) { await ask(id); prompt(created).close(); await wait(); }
	vi.resetModules();
	mod = await import('../src/background/requests');
	expect((await ask('4')).got).toMatchObject([{ error: expect.stringContaining('told no several times') }]);
});

test('what is allowed in a normal window is asked in a private one', async () => {
	const { allow } = await import('../src/background/grants');
	const { active } = await vault.state();
	await allow('https://a.example', active, { method: 'getPublicKey' }, 3600);
	const normal = page(), secret = page('https://a.example', true);
	mod.pagePort(normal.port); mod.pagePort(secret.port);
	normal.say({ id: '1', method: 'getPublicKey' });
	secret.say({ id: '1', method: 'getPublicKey' });
	await wait();
	expect(normal.got).toMatchObject([{ result: active }]);
	expect(secret.got).toEqual([]);
	const window = prompt(1);
	await wait();
	expect(shown(window)?.canRemember).toBe(false);
});

test('without an answer from the relays a site is not told that there are none', async () => {
	const { allow } = await import('../src/background/grants');
	const { active } = await vault.state();
	await allow('https://a.example', active, { method: 'getPublicKey' }, 3600);
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '1', method: 'getRelays' });
	await wait();
	expect(site.got).toMatchObject([{ error: 'It could not be done' }]);
});

/** A browser that opens the popup from the background, and one that doesn't. */
const withAction = (openPopup: () => Promise<void>) => {
	const action = { setBadgeText: vi.fn(async () => undefined), setPopup: vi.fn(async () => undefined), openPopup: vi.fn(openPopup) };
	Object.assign(chrome, { action });
	return action;
};
const inside = () => { const opened = openPort({}); mod.promptPort(opened.port); return opened; };
afterEach(() => { delete (chrome as { action?: unknown }).action; });

test('it asks in the popup when the browser lets it, and closing it is not a no', async () => {
	let popup: ReturnType<typeof inside> | undefined;
	const action = withAction(async () => { popup = inside(); });
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '1', method: 'getPublicKey' });
	await wait();
	expect(chrome.windows.create).not.toHaveBeenCalled();
	expect(shown(popup!)?.origin).toBe('https://a.example');
	popup!.close();
	await wait();
	expect(site.got).toEqual([]);
	expect(action.setBadgeText).toHaveBeenLastCalledWith({ text: '1' });
	expect(action.setPopup).toHaveBeenLastCalledWith({ popup: 'prompt.html?popup' });
	const again = inside();
	await wait();
	again.say({ id: shown(again)?.id, answer: 'allow', seconds: 0 });
	await wait();
	expect(site.got).toMatchObject([{ id: '1', result: expect.any(String) }]);
	expect(action.setPopup).toHaveBeenLastCalledWith({ popup: 'popup.html' });
	expect(action.setBadgeText).toHaveBeenLastCalledWith({ text: '' });
});

test('it asks in a window when the popup does not open, or when that was chosen', async () => {
	const action = withAction(async () => { throw new Error('no'); });
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '1', method: 'getPublicKey' });
	await wait(1800);
	expect(chrome.windows.create).toHaveBeenCalledTimes(1);
	expect(action.setPopup).toHaveBeenLastCalledWith({ popup: 'popup.html' });
	prompt(1).close();
	await wait();
	expect(site.got).toMatchObject([{ error: 'The user rejected the request' }]);
	const { read, saveSettings } = await import('../src/background/store');
	await saveSettings({ ...await read('settings'), ask: 'window' });
	action.openPopup.mockClear();
	site.say({ id: '2', method: 'getPublicKey' });
	await wait();
	expect(action.openPopup).not.toHaveBeenCalled();
	expect(chrome.windows.create).toHaveBeenCalledTimes(2);
});

test('a site gets the key chosen for it, and what it signs is written down', async () => {
	const { allow } = await import('../src/background/grants');
	const { choose } = await import('../src/background/sites');
	const { history } = await import('../src/background/history');
	await vault.create('Other', 'a password for tests');
	const [first, other] = (await vault.state()).keys.map(key => key.pubkey);
	const chosen = (await vault.state()).active == first ? other : first;
	await choose('https://a.example', chosen);
	const event = { kind: 1, content: 'hi', tags: [], created_at: Math.floor(Date.now() / 1000) };
	await allow('https://a.example', chosen, { method: 'signEvent', event } as never, 3600);
	const site = page(), secret = page('https://a.example', true); mod.pagePort(site.port);
	site.say({ id: '1', method: 'signEvent', params: [event] });
	await wait(60);
	expect(site.got).toMatchObject([{ result: { pubkey: chosen, content: 'hi' } }]);
	expect(await history('https://a.example')).toMatchObject([{ how: 'free', text: 'hi', pubkey: chosen }]);
	mod.pagePort(secret.port);
	secret.say({ id: '1', method: 'signEvent', params: [event] });
	await wait(60);
	const window = prompt(1); await wait();
	window.say({ id: shown(window)?.id, answer: 'allow', seconds: 0 });
	await wait(60);
	expect(secret.got).toMatchObject([{ result: { pubkey: chosen } }]);
	expect(await history('https://a.example')).toHaveLength(1);
});

test('a site that changes of account is asked once, and then goes from one key to the other', async () => {
	const { allow } = await import('../src/background/grants');
	const { keyFor } = await import('../src/background/sites');
	await vault.create('Other', 'a password for tests');
	const first = await keyFor('https://a.example'), other = (await vault.state()).keys.map(key => key.pubkey).find(key => key != first)!;
	await allow('https://a.example', first, { method: 'getPublicKey' }, 3600);
	const site = page(); mod.pagePort(site.port);
	const event = (pubkey: string) => ({ kind: 1, content: 'x', tags: [], pubkey });
	site.say({ id: '1', method: 'signEvent', params: [event(other)] });
	await wait(60);
	const window = prompt(1); await wait();
	expect(shown(window)).toMatchObject({ as: 'Test', from: 'Other', otherKey: false });
	window.say({ id: shown(window)?.id, answer: 'allow', seconds: 3600 });
	await wait(80);
	expect(site.got).toMatchObject([{ id: '1', result: { pubkey: other } }]);
	expect(await keyFor('https://a.example')).toBe(other);
	site.say({ id: '2', method: 'signEvent', params: [event(other)] });
	await wait(60);
	expect(site.got[1]).toMatchObject({ id: '2', result: { pubkey: other } });
	// Back to the first. It is seen but was not allowed to sign, so it asks, as that key and with nothing to change.
	site.say({ id: '3', method: 'signEvent', params: [event(first)] });
	await wait(60);
	expect(await keyFor('https://a.example')).toBe(first);
	const again = prompt(2); await wait();
	expect(shown(again)).toMatchObject({ as: 'Other', from: '' });
});

test('a key that is not here is asked about and never signed', async () => {
	const { allow } = await import('../src/background/grants');
	const { active } = await vault.state();
	await allow('https://a.example', active, { method: 'getPublicKey' }, 3600);
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '1', method: 'signEvent', params: [{ kind: 1, content: 'x', tags: [], pubkey: 'ab'.repeat(32) }] });
	await wait();
	const window = prompt(1); await wait();
	expect(shown(window)).toMatchObject({ otherKey: true });
	window.say({ id: shown(window)?.id, answer: 'allow', seconds: 0 });
	await wait(50);
	expect(site.got).toEqual([]);
});

test('closing the popup many times leaves what comes next on the icon, and never without an answer', async () => {
	let popup: ReturnType<typeof inside> | undefined;
	const action = withAction(async () => { popup = inside(); });
	const site = page(); mod.pagePort(site.port);
	for (const id of ['1', '2', '3']) { site.say({ id, method: 'getPublicKey' }); await wait(); popup!.close(); await wait(); }
	action.openPopup.mockClear();
	site.say({ id: '4', method: 'getPublicKey' });
	await wait();
	expect(action.openPopup).not.toHaveBeenCalled();
	expect(action.setBadgeText).toHaveBeenLastCalledWith({ text: '4' });
	expect(action.setPopup).toHaveBeenLastCalledWith({ popup: 'prompt.html?popup' });
	expect(site.got).toEqual([]);
});

/** Three times no, so the site has to wait. */
const tellNo = async (): Promise<void> => {
	for (const id of ['1', '2', '3']) { const site = page(); mod.pagePort(site.port); site.say({ id, method: 'getPublicKey' }); await wait(); prompt(created).close(); await wait(); }
};

test('a press on the page after the last no asks again, and one from before does not', async () => {
	const before = Date.now();
	await tellNo();
	const site = page(); mod.pagePort(site.port);
	site.say({ id: '4', method: 'getPublicKey', pressed: before });
	await wait();
	expect(site.got).toMatchObject([{ id: '4', error: expect.any(String) }]);
	site.say({ id: '5', method: 'getPublicKey', pressed: Date.now() + 60000 });
	await wait();
	expect(site.got).toHaveLength(2);
	const opened = created;
	site.say({ id: '6', method: 'getPublicKey', pressed: Date.now() });
	await wait();
	expect(created).toBe(opened + 1);
	expect(site.got).toHaveLength(2);
	// A no again is a no, until the next press.
	const pressed = Date.now(); await wait();
	prompt(created).close(); await wait();
	site.say({ id: '7', method: 'getPublicKey', pressed }); await wait();
	expect(site.got).toHaveLength(4);
});

test('what is refused without asking is counted for its site, and it can be let ask again', async () => {
	const sites = await import('../src/background/sites');
	await tellNo();
	const site = page(); mod.pagePort(site.port);
	for (const id of ['4', '5']) { site.say({ id, method: 'signEvent', params: [{ kind: 7, content: '+', tags: [] }] }); await wait(); }
	site.say({ id: '6', method: 'signEvent', params: ['nothing'] }); await wait();
	const view = await sites.view('https://a.example');
	expect(view.paused).toBe(true);
	expect(view.silent).toMatchObject([{ why: 'invalid', what: '', times: 1 }, { why: 'paused', what: 'sign', kind: 7, times: 2 }]);
	expect((await sites.all()).find(row => row.origin == 'https://a.example')?.paused).toBe(true);
	await sites.wake('https://a.example');
	const opened = created;
	site.say({ id: '7', method: 'getPublicKey' }); await wait();
	expect(created).toBe(opened + 1);
	await sites.forget('https://a.example');
	expect((await sites.view('https://a.example')).silent).toEqual([]);
});

test('a private window leaves nothing of what was refused', async () => {
	const sites = await import('../src/background/sites');
	await tellNo();
	const site = page('https://a.example', true); mod.pagePort(site.port);
	site.say({ id: '4', method: 'getPublicKey' }); await wait();
	expect((await sites.view('https://a.example')).silent).toEqual([]);
});

test('with no windows, as in a phone, it asks in a tab and goes back to the page', async () => {
	const { windows } = chrome;
	const tabs = { create: vi.fn(async () => ({ id: 7 })), update: vi.fn(async () => undefined), remove: vi.fn(async () => undefined) };
	Object.assign(chrome, { windows: undefined, tabs });
	try {
		const site = openPort({ id: 'own-id', origin: 'https://a.example', url: 'https://a.example', frameId: 0, tab: { id: 3 } }); mod.pagePort(site.port);
		site.say({ id: '1', method: 'getPublicKey' });
		await wait();
		expect(tabs.create).toHaveBeenCalledWith({ url: 'chrome-extension://own-id/prompt.html', active: true });
		const tab = openPort({ tab: { id: 7 } }); mod.promptPort(tab.port);
		await wait();
		tab.say({ id: shown(tab)!.id, answer: 'allow', seconds: 0 });
		await wait(50);
		expect(site.got).toMatchObject([{ id: '1', result: expect.any(String) }]);
		expect(tabs.update).toHaveBeenCalledWith(3, { active: true });
		expect(tabs.remove).toHaveBeenCalledWith(7);
		site.say({ id: '2', method: 'getPublicKey' });
		await wait();
		mod.windowClosed(7);
		await wait();
		expect(site.got[1]).toMatchObject({ id: '2', error: expect.stringContaining('rejected') });
	} finally { Object.assign(chrome, { windows, tabs: undefined }); }
});
