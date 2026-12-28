import { npubEncode } from 'nostr-tools/nip19';

/** Outside text made safe to show. Controls and direction marks can make a line read as something else. */
const plain = (value: unknown, max = 5000): string => {
	if (typeof value != 'string') return '';
	const text = value
		.replace(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u061C\u200B\u200E\u200F\u202A-\u202E\u2060-\u2069\uFEFF]/g, '\uFFFD')
		.replace(/(\p{M}{3})\p{M}+/gu, '$1');
	return text.length > max ? `${text.slice(0, max)}…` : text;
};

const isHexKey = (value: unknown): value is string => typeof value == 'string' && /^[0-9a-f]{64}$/.test(value);

const npub = (pubkey: string): string => { try { return npubEncode(pubkey); } catch { return pubkey; } };
const shortNpub = (pubkey: string): string => { const full = npub(pubkey); return `${full.slice(0, 12)}…${full.slice(-8)}`; };

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en')} ${n == 1 ? one : many}`;

export { count, isHexKey, npub, plain, shortNpub };
