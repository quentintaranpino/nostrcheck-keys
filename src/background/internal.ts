/** Messages from the pages of the extension. The sender is checked before they get here. */
import { isObject } from '../shared/validate';
import { addressState } from './nip05';
import * as grants from './grants';
import * as identity from './identity';
import { dropKey, forgetRelays, refresh } from './requests';
import { read, saveSettings } from './store';
import * as vault from './vault';

type Handler = (input: Record<string, unknown>) => Promise<unknown>;

const needsOpen = (run: Handler): Handler => async input => {
	if (await vault.isLocked()) throw new Error('Unlock first.');
	return run(input);
};

const HANDLERS: Record<string, Handler> = {
	state: vault.state,
	unlock: async ({ password }) => { await vault.unlock(password); await refresh(); },
	lock: vault.lock,
	// For whoever forgot the password, so they work while it is locked.
	'key.sealed': ({ pubkey }) => vault.sealedCopy(pubkey),
	erase: async ({ sure }) => { const keys = await read('keys'); await vault.erase(sure); for (const key of keys) await dropKey(key.pubkey); },
	'key.create': ({ name, password }) => vault.create(name, password),
	'key.import': ({ text, copyPassword, name, password }) => vault.importKey(text, copyPassword, name, password),
	'key.rename': needsOpen(({ pubkey, name }) => vault.rename(pubkey, name)),
	'key.use': needsOpen(({ pubkey }) => vault.use(pubkey)),
	'key.remove': needsOpen(async ({ pubkey }) => { await vault.remove(pubkey); await dropKey(pubkey); }),
	'key.reveal': needsOpen(({ pubkey, password }) => vault.reveal(pubkey, password)),
	'key.export': needsOpen(({ pubkey, password, filePassword }) => vault.exportKey(pubkey, password, filePassword)),
	'key.saved': needsOpen(({ pubkey }) => vault.markSaved(pubkey)),
	sites: needsOpen(grants.list),
	'sites.revoke': needsOpen(({ origin, pubkey, what }) => grants.revoke(origin, pubkey, what)),
	settings: needsOpen(({ lockMinutes, relays }) => saveSettings(lockMinutes, relays)),
	identity: needsOpen(identity.load),
	address: needsOpen(async ({ address }) => addressState(String(address ?? ''), await read('active'))),
	review: needsOpen(input => identity.review(input.what == 'servers' ? 'servers' : 'relays', input)),
	publish: needsOpen(async ({ token }) => { try { return await identity.publishPlan(token); } finally { forgetRelays(); } }),
};

const internal = async (message: unknown): Promise<unknown> => {
	const name = isObject(message) ? String(message.do) : '';
	if (!isObject(message) || !Object.hasOwn(HANDLERS, name)) throw new Error('Unknown request');
	const result = await HANDLERS[name](message);
	if (name != 'lock') await vault.touch();
	return result ?? null;
};

export { internal };
