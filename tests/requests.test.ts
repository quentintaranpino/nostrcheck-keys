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
	expect((await ask('4')).got).toMatchObject([{ error: 'Rejected too many times. Wait a minute' }]);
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
