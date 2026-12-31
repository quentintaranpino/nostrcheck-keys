/** Messages from the pages of the extension. The sender is checked before they get here. */
import { t } from '../shared/i18n';
import { isObject } from '../shared/validate';
import { refreshFace } from './faces';
import { revoke } from './grants';
import * as identity from './identity';
import { dropKey, forgetRelays, refresh } from './requests';
import { loadLanguage, read, saveSettings } from './store';
import { forgetSilent } from './silent';
import * as sites from './sites';
import * as vault from './vault';

type Handler = (input: Record<string, unknown>) => Promise<unknown>;

const needsOpen = (run: Handler): Handler => async input => {
	if (await vault.isLocked()) throw new Error(t('error.unlock-first'));
	return run(input);
};

const HANDLERS: Record<string, Handler> = {
	state: async () => { const state = await vault.state(); if (!state.locked) { if (state.seen) refreshFace(state.active); else identity.prepare(); } return state; },
	unlock: async ({ password }) => { await vault.unlock(password); await refresh(); },
	lock: vault.lock,
	// For whoever forgot the password, so they work while it is locked.
	'key.sealed': ({ pubkey }) => vault.sealedCopy(pubkey),
	erase: async ({ sure }) => { const keys = await read('keys'); await vault.erase(sure); await forgetSilent(); for (const key of keys) await dropKey(key.pubkey); },
	'key.create': ({ name, password }) => vault.create(name, password),
	'key.import': ({ text, copyPassword, name, password }) => vault.importKey(text, copyPassword, name, password),
	'key.rename': needsOpen(({ pubkey, name }) => vault.rename(pubkey, name)),
	'key.color': needsOpen(({ pubkey, color }) => vault.paint(pubkey, color)),
	'key.use': needsOpen(({ pubkey }) => vault.use(pubkey)),
	'key.remove': needsOpen(async ({ pubkey }) => { await vault.remove(pubkey); await dropKey(pubkey); }),
	'key.reveal': needsOpen(({ pubkey, password }) => vault.reveal(pubkey, password)),
	'key.export': needsOpen(({ pubkey, password, filePassword }) => vault.exportKey(pubkey, password, filePassword)),
	'key.saved': needsOpen(({ pubkey }) => vault.markSaved(pubkey)),
	site: needsOpen(async ({ origin }) => { const view = await sites.view(origin); refreshFace(view.pubkey); return view; }),
	'site.key': needsOpen(({ origin, pubkey }) => sites.choose(origin, pubkey)),
	'site.wake': needsOpen(({ origin }) => sites.wake(origin)),
	'site.forget': needsOpen(({ origin }) => sites.forget(origin)),
	sites: needsOpen(sites.all),
	'sites.revoke': needsOpen(({ origin, pubkey, what }) => revoke(origin, pubkey, what)),
	settings: needsOpen(async input => { const saved = await saveSettings(input); if (!saved.history) await forgetSilent(); return saved; }),
	identity: needsOpen(identity.load),
	address: needsOpen(async ({ address }) => identity.addressOf(String(address ?? ''))),
	review: needsOpen(input => identity.review(input.what == 'servers' ? 'servers' : 'relays', input)),
	publish: needsOpen(async ({ token }) => { try { return await identity.publishPlan(token); } finally { forgetRelays(); await identity.forget(); } }),
};

const internal = async (message: unknown): Promise<unknown> => {
	const name = isObject(message) ? String(message.do) : '';
	if (!isObject(message) || !Object.hasOwn(HANDLERS, name)) throw new Error('Unknown request');
	await loadLanguage();
	const result = await HANDLERS[name](message);
	if (name != 'lock') await vault.touch();
	return result ?? null;
};

export { internal };
