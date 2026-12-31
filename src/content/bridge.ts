/** Carries requests from the page to the background and back. It never sees a private key. */
(() => {
	const ASK = 'nostrcheck-keys-ask';
	const REPLY = 'nostrcheck-keys-reply';
	const runtime = ((globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome).runtime;
	const NEXT = 'nostrcheck-keys-next';
	if (window.origin == 'null') return;

	let port: chrome.runtime.Port | null = null;
	const waiting = new Map<string, { method: unknown; params: unknown; again?: boolean }>();
	// When the person last pressed something here. The page can't pretend it, and it is put before any of its own.
	let pressed = 0;
	for (const name of ['pointerdown', 'keydown']) window.addEventListener(name, event => { if (event.isTrusted) pressed = Date.now(); }, true);
	const reply = (id: string, body: object): void => {
		waiting.delete(id);
		window.postMessage({ ...body, type: REPLY, id }, window.location.origin);
	};

	const interrupt = (): void => { for (const id of [...waiting.keys()]) reply(id, { error: 'The request was interrupted. Try again' }); };

	/** The background was stopped or renewed with a request on its way: it is asked again, once. */
	const retry = (): void => {
		for (const [id, request] of [...waiting]) {
			if (request.again) { reply(id, { error: 'The request was interrupted. Try again' }); continue; }
			request.again = true;
			send(id, request);
		}
	};

	const send = (id: string, { method, params }: { method: unknown; params: unknown }): void => {
		try {
			port ??= connect();
			port.postMessage({ id, method, params, pressed });
		} catch {
			port = null;
			reply(id, { error: 'nostrcheck keys was updated. Reload the page' });
		}
	};

	const connect = (): chrome.runtime.Port => {
		const opened = runtime.connect({ name: 'page' });
		opened.onMessage.addListener((message: { id: string; result?: unknown; error?: string }) => reply(message.id, message));
		opened.onDisconnect.addListener(() => {
			void runtime.lastError;
			if (port != opened) return;
			port = null;
			retry();
		});
		return opened;
	};

	// The browser can keep the page to come back to it, but not the port, and doesn't say that it is gone.
	const hangUp = (): void => { const old = port; port = null; old?.disconnect(); };
	window.addEventListener('pagehide', () => {
		hangUp();
		interrupt();
	});

	const me = Math.random();
	const listen = (event: MessageEvent): void => {
		if (event.source != window) return;
		// The extension was updated and this one can't reach it any more. The new one answers from now on, what was waiting too.
		if (event.data?.type == NEXT && event.data.by != me) {
			window.removeEventListener('message', listen);
			hangUp();
			for (const [id, { method, params }] of waiting) window.postMessage({ type: ASK, id, method, params }, window.location.origin);
			waiting.clear();
			return;
		}
		if (event.data?.type != ASK || typeof event.data.id != 'string') return;
		const { id, method, params } = event.data;
		waiting.set(id, { method, params });
		send(id, { method, params });
	};
	window.addEventListener('message', listen);
	// It always comes before the page, except when it is put in one that was already open.
	if (document.readyState != 'loading') window.postMessage({ type: NEXT, by: me }, window.location.origin);
})();
