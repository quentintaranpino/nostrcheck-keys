/** `window.nostr` (NIP-07). It runs in the page, so it holds nothing and decides nothing. */
(() => {
	const ASK = 'nostrcheck-keys-ask';
	const REPLY = 'nostrcheck-keys-reply';
	// The location keeps its address in a page without an origin of its own.
	if (window.origin == 'null' || 'nostr' in window) return;

	const waiting = new Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
	window.addEventListener('message', event => {
		if (event.source != window || event.data?.type != REPLY) return;
		const { id, result, error } = event.data;
		const call = waiting.get(id);
		if (!call) return;
		waiting.delete(id);
		if (error) call.reject(new Error(String(error)));
		else call.resolve(result);
	});

	let last = 0;
	const ask = (method: string, ...params: unknown[]): Promise<unknown> => new Promise((resolve, reject) => {
		const id = `${Date.now()}-${++last}`;
		waiting.set(id, { resolve, reject });
		try { window.postMessage({ type: ASK, id, method, params }, window.location.origin); } catch (error) { waiting.delete(id); reject(error); }
	});

	const pair = (name: string) => Object.freeze({
		encrypt: (pubkey: string, text: string) => ask(`${name}.encrypt`, pubkey, text),
		decrypt: (pubkey: string, text: string) => ask(`${name}.decrypt`, pubkey, text),
	});
	const nostr = Object.freeze({
		getPublicKey: () => ask('getPublicKey'),
		signEvent: (event: object) => ask('signEvent', event),
		getRelays: () => ask('getRelays'),
		nip04: pair('nip04'),
		nip44: pair('nip44'),
	});
	// Another signer in the same browser can still take its place.
	Object.defineProperty(window, 'nostr', { value: nostr, configurable: true, writable: true, enumerable: true });
})();
