import { afterEach, expect, test, vi } from 'vitest';

type Listener = (event: object) => void;
// They are scripts and not modules, so they run when they are loaded.
const run = (name: string): Promise<unknown> => import(`../src/content/${name}.ts`);
const PAGE = 'https://a.example';

/** A page with only what the two scripts use. */
const openPage = (origin = PAGE, readyState = 'loading') => {
	const listeners: Record<string, Listener[]> = {};
	const sent: { id?: string; type?: string; error?: string }[] = [];
	const page = {
		origin, location: { origin: PAGE },
		addEventListener: (name: string, tell: Listener) => { (listeners[name] ??= []).push(tell); },
		removeEventListener: (name: string, tell: Listener) => { listeners[name] = (listeners[name] || []).filter(one => one != tell); },
		postMessage: (data: object) => { sent.push(data); },
	};
	vi.stubGlobal('window', page);
	vi.stubGlobal('document', { readyState });
	return { page, sent, fire: (name: string, data?: object) => listeners[name]?.forEach(tell => tell({ source: page, data })) };
};

afterEach(() => { vi.unstubAllGlobals(); vi.resetModules(); });

test('a page that is kept to come back to it asks again on a new port', async () => {
	const ports: { postMessage: ReturnType<typeof vi.fn>; disconnect: ReturnType<typeof vi.fn> }[] = [];
	const connect = () => { const port = { postMessage: vi.fn(), disconnect: vi.fn(), onMessage: { addListener: () => undefined }, onDisconnect: { addListener: () => undefined } }; ports.push(port); return port; };
	vi.stubGlobal('chrome', { runtime: { connect } });
	const { sent, fire } = openPage();
	await run('bridge');
	fire('message', { type: 'nostrcheck-keys-ask', id: '1', method: 'getPublicKey' });
	fire('pagehide');
	expect(ports[0].disconnect).toHaveBeenCalled();
	expect(sent).toMatchObject([{ id: '1', error: 'The request was interrupted. Try again' }]);
	fire('message', { type: 'nostrcheck-keys-ask', id: '2', method: 'getPublicKey' });
	expect(ports).toHaveLength(2);
	expect(ports[1].postMessage).toHaveBeenCalledWith(expect.objectContaining({ id: '2' }));
});

test('a sandboxed page has no signer, because nobody could answer it', async () => {
	const { page } = openPage('null');
	await run('provider');
	expect('nostr' in page).toBe(false);
});

test('a normal page has it', async () => {
	const { page } = openPage();
	await run('provider');
	expect('nostr' in page).toBe(true);
});

test('after an update the old script steps aside for the one put in the open page', async () => {
	const connect = vi.fn(() => { throw new Error('Extension context invalidated.'); });
	vi.stubGlobal('chrome', { runtime: { connect } });
	const { sent, fire } = openPage();
	await run('bridge');
	expect(sent).toEqual([]);
	fire('message', { type: 'nostrcheck-keys-next', by: 2 });
	fire('message', { type: 'nostrcheck-keys-ask', id: '1', method: 'getPublicKey' });
	expect(connect).not.toHaveBeenCalled();
	expect(sent).toEqual([]);
});

test('the one put in an open page says that it is there, and stays', async () => {
	const post = vi.fn();
	vi.stubGlobal('chrome', { runtime: { connect: () => ({ postMessage: post, disconnect: vi.fn(), onMessage: { addListener: () => undefined }, onDisconnect: { addListener: () => undefined } }) } });
	const { sent, fire } = openPage(PAGE, 'complete');
	await run('bridge');
	expect(sent).toMatchObject([{ type: 'nostrcheck-keys-next' }]);
	fire('message', sent[0]);
	fire('message', { type: 'nostrcheck-keys-ask', id: '1', method: 'getPublicKey' });
	expect(post).toHaveBeenCalled();
});

test('only a press of the person counts, and the page can not say it', async () => {
	const postMessage = vi.fn();
	vi.stubGlobal('chrome', { runtime: { connect: () => ({ postMessage, disconnect: vi.fn(), onMessage: { addListener: () => undefined }, onDisconnect: { addListener: () => undefined } }) } });
	const listeners: Record<string, Listener> = {};
	const { page, fire } = openPage();
	const add = page.addEventListener;
	page.addEventListener = (name, tell) => { listeners[name] = tell; add(name, tell); };
	await run('bridge');
	listeners.pointerdown({ isTrusted: false });
	fire('message', { type: 'nostrcheck-keys-ask', id: '1', method: 'getPublicKey', pressed: 5 });
	expect(postMessage).toHaveBeenLastCalledWith(expect.objectContaining({ pressed: 0 }));
	listeners.pointerdown({ isTrusted: true });
	fire('message', { type: 'nostrcheck-keys-ask', id: '2', method: 'getPublicKey' });
	expect(postMessage.mock.lastCall![0].pressed).toBeGreaterThan(0);
});
