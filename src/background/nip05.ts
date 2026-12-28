/** Whether a Nostr address (NIP-05) points to a key, asked to its own domain. */
import type { AddressState } from '../shared/types';

const ADDRESS = /^([a-z0-9._-]+)@((?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9])$/i;

const addressState = async (address: string, pubkey: string): Promise<AddressState> => {
	const [, name, domain] = ADDRESS.exec(address.trim()) || [];
	if (!name) return 'unknown';
	const wanted = name.toLowerCase();
	try {
		const response = await fetch(`https://${domain}/.well-known/nostr.json?name=${encodeURIComponent(wanted)}`, { signal: AbortSignal.timeout(8000), credentials: 'omit', redirect: 'error', referrerPolicy: 'no-referrer' });
		if (response.status == 404) return 'no';
		if (!response.ok) return 'unknown';
		const names = (await response.json())?.names;
		if (!names || typeof names != 'object') return 'unknown';
		return String(names[wanted] ?? names[name] ?? '').toLowerCase() == pubkey ? 'yes' : 'no';
	} catch { return 'unknown'; }
};

export { addressState };
