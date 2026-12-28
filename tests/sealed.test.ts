import { bytesToHex, hexToBytes } from 'nostr-tools/utils';
import { encrypt } from 'nostr-tools/nip49';
import { describe, expect, test } from 'vitest';
import { costOf, isWhole, open, seal } from '../src/background/sealed';

// From the text of NIP-49.
const VECTOR = 'ncryptsec1qgg9947rlpvqu76pj5ecreduf9jxhselq2nae2kghhvd5g7dgjtcxfqtd67p9m0w57lspw8gsq6yphnm8623nsl8xn9j4jdzz84zm3frztj3z7s35vpzmqf6ksu8r89qk5z2zxfmu5gv8th8wclt0h4p';
const SECRET = '3501454135014541350145413501453fefb02227e449e57cf4d3a3ce05378683';

describe('NIP-49', () => {
	test('opens the vector of the specification', () => {
		expect(bytesToHex(open(VECTOR, 'nostr')!)).toBe(SECRET);
		expect(costOf(VECTOR)).toBe(16);
	});
	test('round trip, and another password does not open it', () => {
		const text = seal(hexToBytes(SECRET), 'a long password', 1);
		expect(text).toMatch(/^ncryptsec1/);
		expect(bytesToHex(open(text, 'a long password')!)).toBe(SECRET);
		expect(open(text, 'another password')).toBeNull();
	});
	test('the same password written in another Unicode form opens it', () => {
		const text = seal(hexToBytes(SECRET), 'contrase\u00f1a larga', 1);
		expect(open(text, 'contrasen\u0303a larga')).not.toBeNull();
	});
	test('damaged and foreign text is refused', () => {
		expect(open(VECTOR.replace('qgg', 'qgq'), 'nostr')).toBeNull();
		expect(open('nsec1abc', 'nostr')).toBeNull();
		expect(costOf('')).toBe(-1);
	});
	test('damage is told without the password', () => {
		expect(isWhole(VECTOR)).toBe(true);
		expect(isWhole(seal(hexToBytes(SECRET), 'a long password', 1))).toBe(true);
		for (const at of [12, 60, VECTOR.length - 1]) expect(isWhole(VECTOR.slice(0, at) + (VECTOR[at] == 'q' ? 'p' : 'q') + VECTOR.slice(at + 1))).toBe(false);
		expect(isWhole('nsec1abc')).toBe(false);
	});
	test('the cost is read without opening it', () => {
		expect(costOf(encrypt(hexToBytes(SECRET), 'x', 4))).toBe(4);
	});
});
