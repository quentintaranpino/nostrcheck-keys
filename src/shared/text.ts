import { npubEncode } from 'nostr-tools/nip19';

// Controls, direction marks and characters that draw nothing. The ones that emoji and some scripts need stay
// where they have a use, one at a time, and are marked when they come in a row.
const UNSEEN = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u034F\u061C\u115F\u1160\u17B4\u17B5\u180B-\u180F\u200B\u200E\u200F\u2028-\u202E\u2060-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]|[\u200C\u200D\uFE00-\uFE0F]{2,}|(?<!\u{1F3F4}[\u{E0020}-\u{E007F}]{0,6})[\u{E0000}-\u{E007F}]|(?<!\p{Script=Han})[\u{E0100}-\u{E01EF}]/gu;

/** Outside text made safe to show. What is not seen can make a line read as something else. */
const plain = (value: unknown, max = 5000): string => {
	if (typeof value != 'string') return '';
	const text = value.replace(UNSEEN, '\uFFFD').replace(/(\p{M}{3})\p{M}+/gu, '$1');
	return text.length > max ? `${text.slice(0, max)}…` : text;
};

const isHexKey = (value: unknown): value is string => typeof value == 'string' && /^[0-9a-f]{64}$/.test(value);

const npub = (pubkey: string): string => { try { return npubEncode(pubkey); } catch { return pubkey; } };
const shortNpub = (pubkey: string): string => { const full = npub(pubkey); return `${full.slice(0, 12)}…${full.slice(-8)}`; };

const count = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString('en')} ${n == 1 ? one : many}`;

/** A date from seconds, or empty when it is out of what a date can be. */
const dateOf = (seconds: number): string => {
	const date = new Date(seconds * 1000);
	return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

export { count, dateOf, isHexKey, npub, plain, shortNpub };
