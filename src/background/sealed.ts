/** NIP-49. A key encrypted under a password, in the format other Nostr apps read. */
import { decrypt, encrypt } from 'nostr-tools/nip49';

const LOG_N = 16;
// Above this, opening it takes gigabytes of memory.
const MAX_LOG_N = 20;
const MIN_PASSWORD = 10;
const CHARS = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';

/** The scrypt cost written in an ncryptsec, or -1 when it is not one. */
const costOf = (text: string): number => {
	const [, data] = /^ncryptsec1([02-9ac-hj-np-z]{100,300})$/.exec(text) || [];
	if (!data) return -1;
	const bits = [...data.slice(0, 4)].reduce((sum, char) => sum * 32 + CHARS.indexOf(char), 0);
	return bits >> 12 == 2 ? (bits >> 4) & 0xff : -1;
};

/** Whether the text is whole, by its own checksum (BIP-173). Told without the password and at no cost. */
const isWhole = (text: string): boolean => {
	if (costOf(text) < 0) return false;
	const name = [...'ncryptsec'].map(char => char.charCodeAt(0));
	const values = [...name.map(code => code >> 5), 0, ...name.map(code => code & 31), ...[...text.slice(10)].map(char => CHARS.indexOf(char))];
	const sum = values.reduce((check, value) => {
		const top = check >>> 25;
		return [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3].reduce((next, part, i) => top >> i & 1 ? next ^ part : next, (check & 0x1ffffff) << 5 ^ value);
	}, 1);
	return sum == 1;
};

const seal = (secret: Uint8Array, password: string, safety: 0 | 1 | 2): string => encrypt(secret, password, LOG_N, safety);

/** The key, or null when the password is another one or the text is damaged. */
const open = (text: string, password: string): Uint8Array | null => {
	const cost = costOf(text);
	if (cost < 1 || cost > MAX_LOG_N) return null;
	try { return decrypt(text, password); } catch { return null; }
};

export { MAX_LOG_N, MIN_PASSWORD, costOf, isWhole, open, seal };
