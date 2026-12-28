import { afterEach, expect, test, vi } from 'vitest';

type Listener = (event: object) => void;
// They are scripts and not modules, so they run when they are loaded.
const run = (name: string): Promise<unknown> => import(`../src/content/${name}.ts`);
const PAGE = 'https://a.example';

/** A page with only what the two scripts use. */
const openPage = (origin = PAGE) => {
	const listeners: Record<string, Listener[]> = {};
	const sent: { id?: string; type?: string; error?: string }[] = [];
	const page = {
		origin, location: { origin: PAGE },
		addEventListener: (name: string, tell: Listener) => { (listeners[name] ??= []).push(tell); },
		postMessage: (data: object) => { sent.push(data); },
	};
	vi.stubGlobal('window', page);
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
