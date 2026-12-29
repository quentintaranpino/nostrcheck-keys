import { generateSecretKey, getPublicKey } from 'nostr-tools/pure';
import { nsecEncode } from 'nostr-tools/nip19';
import { bytesToHex } from 'nostr-tools/utils';
import { afterEach, expect, test, vi } from 'vitest';
import * as vault from '../src/background/vault';
import { read, saveSettings } from '../src/background/store';
import { seal } from '../src/background/sealed';

const PASSWORD = 'a password for tests';

afterEach(() => { vi.useRealTimers(); });

test('nothing in clear is written to disk', async () => {
	const secret = generateSecretKey();
	const hex = bytesToHex(secret), nsec = nsecEncode(secret);
	await vault.importKey(nsec, '', 'Test', PASSWORD);
	const disk = JSON.stringify(await Promise.all((['keys', 'active', 'grants', 'settings'] as const).map(read)));
	expect(disk).toContain('ncryptsec1');
	expect(disk).not.toContain(hex);
	expect(disk).not.toContain(nsec);
	expect(disk).not.toContain(PASSWORD);
	expect(JSON.stringify(await chrome.storage.session.get('session'))).not.toContain(PASSWORD);
});

test('there is no vault without a password', async () => {
	await expect(vault.create('Test', '')).rejects.toThrow('10 characters');
	await expect(vault.create('Test', 'short')).rejects.toThrow('10 characters');
	expect(await read('keys')).toHaveLength(0);
});

test('lock, wrong password, unlock', async () => {
	await vault.create('Test', PASSWORD);
	const [key] = await read('keys');
	expect(await vault.withSecret(key.pubkey, getPublicKey)).toBe(key.pubkey);
	await vault.lock();
	expect(await vault.isLocked()).toBe(true);
	await expect(vault.withSecret(key.pubkey, getPublicKey)).rejects.toThrow('locked');
	await expect(vault.unlock('not the password')).rejects.toThrow('not the password');
	expect(await vault.isLocked()).toBe(true);
	await vault.unlock(PASSWORD);
	expect(await vault.withSecret(key.pubkey, getPublicKey)).toBe(key.pubkey);
});

test('locks after the time without use, even if the alarm never came', async () => {
	await vault.create('Test', PASSWORD);
	vi.useFakeTimers({ now: Date.now() + 14 * 60000, toFake: ['Date'] });
	expect(await vault.isLocked()).toBe(false);
	await vault.touch();
	vi.setSystemTime(Date.now() + 14 * 60000);
	expect(await vault.isLocked()).toBe(false);
	vi.setSystemTime(Date.now() + 2 * 60000);
	expect(await vault.isLocked()).toBe(true);
	expect(await chrome.storage.session.get('session')).toEqual({});
});

test('a clock set back locks too', async () => {
	await vault.create('Test', PASSWORD);
	vi.useFakeTimers({ now: Date.now() - 86400000, toFake: ['Date'] });
	expect(await vault.isLocked()).toBe(true);
});

test('several keys share one password, and showing one asks for it', async () => {
	await vault.create('One', PASSWORD);
	await expect(vault.create('Two', 'another password')).rejects.toThrow('not the password');
	const secret = generateSecretKey();
	await vault.importKey(seal(secret, 'the copy password', 1), 'the copy password', 'Two', PASSWORD);
	const [one, two] = await read('keys');
	expect(await read('active')).toBe(two.pubkey);
	expect([one.backedUp, two.backedUp]).toEqual([false, true]);
	await expect(vault.importKey(nsecEncode(secret), '', 'Again', PASSWORD)).rejects.toThrow('already here');
	await expect(vault.reveal(two.pubkey, 'not the password')).rejects.toThrow('not the password');
	expect(await vault.reveal(two.pubkey, PASSWORD)).toBe(nsecEncode(secret));
	await expect(vault.exportKey(two.pubkey, 'not the password', 'password of the file')).rejects.toThrow('not the password');
	expect(await vault.exportKey(two.pubkey, PASSWORD, 'password of the file')).toMatch(/^ncryptsec1/);
	await vault.remove(two.pubkey);
	expect(await read('active')).toBe(one.pubkey);
	await vault.remove(one.pubkey);
	expect((await vault.state()).keys).toHaveLength(0);
});

test('locked, no key can be added or removed', async () => {
	await vault.create('One', PASSWORD);
	await vault.lock();
	await expect(vault.create('Two', PASSWORD)).rejects.toThrow('Unlock first');
	await expect(vault.remove((await read('keys'))[0].pubkey)).rejects.toThrow('Unlock first');
});

test('settings are checked', async () => {
	await expect(saveSettings({ lockMinutes: 0, relays: ['wss://a.example', 'wss://b.example'] })).rejects.toThrow();
	await expect(saveSettings({ lockMinutes: 15, relays: ['wss://a.example', 'https://b.example'] })).rejects.toThrow('two relays');
	expect((await saveSettings({ lockMinutes: 5, relays: ['wss://a.example/', 'wss://b.example'] })).relays).toEqual(['wss://a.example', 'wss://b.example']);
});

test('a key in hex', async () => {
	const secret = generateSecretKey();
	await vault.importKey(` ${bytesToHex(secret).toUpperCase()} `, '', 'Hex', PASSWORD);
	const { keys: [key] } = await vault.state();
	expect(key.pubkey).toBe(getPublicKey(secret));
	expect(await vault.reveal(key.pubkey, PASSWORD)).toBe(nsecEncode(secret));
	for (const bad of ['0'.repeat(64), 'f'.repeat(64), 'a'.repeat(63), 'g'.repeat(64)]) await expect(vault.importKey(bad, '', 'Bad', PASSWORD)).rejects.toThrow('not a private key');
});

test('locking wins over whatever was half done', async () => {
	await vault.create('Test', PASSWORD);
	for (const work of [vault.touch, () => vault.unlock(PASSWORD), () => vault.create('Another', PASSWORD).catch(() => undefined)]) {
		for (let steps = 0; steps < 14; steps += work == vault.touch ? 1 : 3) {
			if (await vault.isLocked()) await vault.unlock(PASSWORD);
			const running = work();
			for (let i = 0; i < steps; i++) await null;
			await vault.lock();
			await running;
			expect(await vault.isLocked()).toBe(true);
			for (const { pubkey, name } of (await read('keys')).slice(1)) if (name == 'Another') { await vault.unlock(PASSWORD); await vault.remove(pubkey); }
		}
	}
}, 60000);

test('a damaged copy does not close the way to the others', async () => {
	await vault.create('One', PASSWORD);
	await vault.create('Two', PASSWORD);
	const keys = await read('keys');
	const [bad, good] = keys;
	bad.ncryptsec = bad.ncryptsec.slice(0, -1) + (bad.ncryptsec.endsWith('q') ? 'p' : 'q');
	await chrome.storage.local.set({ keys });
	await vault.lock();
	await expect(vault.unlock('not the password')).rejects.toThrow('not the password');
	await vault.unlock(PASSWORD);
	expect((await vault.state()).keys.map(k => k.damaged)).toEqual([true, false]);
	expect(await vault.withSecret(good.pubkey, getPublicKey)).toBe(good.pubkey);
	await expect(vault.exportKey(bad.pubkey, PASSWORD, 'password of the file')).rejects.toThrow('damaged');
	await vault.create('Three', PASSWORD);
	await vault.remove(bad.pubkey);
	expect(await vault.isLocked()).toBe(false);
	expect(await read('keys')).toHaveLength(2);
});

test('the key, the one in use and the permissions go in one write', async () => {
	await vault.create('One', PASSWORD);
	const set = vi.spyOn(chrome.storage.local, 'set');
	await vault.remove(await read('active'));
	expect(set).toHaveBeenCalledTimes(1);
	expect(set).toHaveBeenCalledWith({ keys: [], active: '', grants: [], sites: {}, log: {}, faces: {}, seen: {} });
	set.mockRestore();
});

test('without the password, the copies can be saved and it can start again', async () => {
	await vault.create('One', PASSWORD);
	await vault.create('Two', PASSWORD);
	const [one, two] = await read('keys');
	await vault.lock();
	expect(await vault.sealedCopy(one.pubkey)).toBe(one.ncryptsec);
	await expect(vault.sealedCopy('f'.repeat(64))).rejects.toThrow('not in this browser');
	for (const sure of [undefined, false, 'true', 1]) await expect(vault.erase(sure)).rejects.toThrow('understand');
	expect(await read('keys')).toHaveLength(2);
	const { relays } = await read('settings');
	await vault.erase(true);
	expect([await read('keys'), await read('active'), await read('grants')]).toEqual([[], '', []]);
	expect((await read('settings')).relays).toEqual(relays);
	await vault.importKey(two.ncryptsec, PASSWORD, 'Two', 'another password');
	expect((await read('keys')).map(key => key.pubkey)).toEqual([two.pubkey]);
});

test('a damaged copy is told while it is locked, and is not offered', async () => {
	await vault.create('One', PASSWORD);
	const [key] = await read('keys');
	await vault.lock();
	await chrome.storage.local.set({ keys: [{ ...key, ncryptsec: key.ncryptsec.slice(0, -8) }] });
	expect((await vault.state()).keys[0].damaged).toBe(true);
	await expect(vault.sealedCopy(key.pubkey)).rejects.toThrow('damaged');
});
