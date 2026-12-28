/** Carries requests from the page to the background and back. It never sees a private key. */
(() => {
	const ASK = 'nostrcheck-keys-ask';
	const REPLY = 'nostrcheck-keys-reply';
	const runtime = ((globalThis as unknown as { browser?: typeof chrome }).browser ?? chrome).runtime;
	if (window.origin == 'null') return;

	let port: chrome.runtime.Port | null = null;
	const waiting = new Set<string>();
	const reply = (id: string, body: object): void => {
		waiting.delete(id);
		window.postMessage({ ...body, type: REPLY, id }, window.location.origin);
	};

	const interrupt = (): void => { for (const id of [...waiting]) reply(id, { error: 'The request was interrupted. Try again' }); };

	const connect = (): chrome.runtime.Port => {
		const opened = runtime.connect({ name: 'page' });
		opened.onMessage.addListener((message: { id: string; result?: unknown; error?: string }) => reply(message.id, message));
		opened.onDisconnect.addListener(() => {
			void runtime.lastError;
			if (port == opened) port = null;
			interrupt();
		});
		return opened;
	};

	// The browser can keep the page to come back to it, but not the port, and doesn't say that it is gone.
	window.addEventListener('pagehide', () => {
		port?.disconnect();
		port = null;
		interrupt();
	});

	window.addEventListener('message', event => {
		if (event.source != window || event.data?.type != ASK || typeof event.data.id != 'string') return;
		const { id, method, params } = event.data;
		waiting.add(id);
		try {
			port ??= connect();
			port.postMessage({ id, method, params });
		} catch {
			port = null;
			reply(id, { error: 'nostrcheck keys was updated. Reload the page' });
		}
	});
})();
