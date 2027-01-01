import { isOwnPage } from '../shared/validate';
import { t } from '../shared/i18n';
import { api } from './api';
import { internal } from './internal';
import { hasWindows } from './place';
import { ownPopup, pagePort, promptPort, windowClosed, windowMoved } from './requests';
import { ALARM, isLocked, lock, onLock, session } from './vault';

const ownPage = (sender?: chrome.runtime.MessageSender): boolean => isOwnPage(sender, api.runtime.id, api.runtime.getURL(''));

// Content scripts have no business with the storage. Firefox may not have this for the local one.
for (const area of [api.storage.session, api.storage.local]) {
	try { area.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })?.catch(() => undefined); } catch { /* not in this browser */ }
}

api.runtime.onConnect.addListener(port => {
	if (port.name == 'page') pagePort(port);
	else if (port.name == 'prompt' && ownPage(port.sender)) promptPort(port);
	else port.disconnect();
});

api.runtime.onMessage.addListener((message, sender, reply) => {
	if (!ownPage(sender)) return false;
	internal(message).then(data => reply({ data }), error => reply({ error: error instanceof Error ? error.message : t('error') }));
	return true;
});

// A background that was stopped could have left the popup of a request in place of its own.
ownPopup();

// The pages that were open keep the script of the version before, which can't reach this one. Firefox renews them itself.
api.runtime.onInstalled?.addListener(async ({ reason }) => {
	if (!api.scripting || reason != 'install' && reason != 'update') return;
	for (const { id, discarded } of await api.tabs.query({ url: ['http://*/*', 'https://*/*'] })) {
		if (id == undefined || discarded) continue;
		const target = { tabId: id };
		api.scripting.executeScript({ target, files: ['bridge.js'], injectImmediately: true }).catch(() => undefined);
		api.scripting.executeScript({ target, files: ['provider.js'], world: 'MAIN', injectImmediately: true }).catch(() => undefined);
	}
});

// Reading the session closes it when its time has passed.
api.alarms.onAlarm.addListener(alarm => { if (alarm.name == ALARM) session(); });

// Some browsers go on in the background after the last window closes.
api.windows?.onRemoved.addListener(async id => {
	windowClosed(id);
	if (!(await api.windows.getAll()).length && !await isLocked()) await lock();
});

// Not in Firefox.
api.windows?.onBoundsChanged?.addListener(windowMoved);
if (!hasWindows()) api.tabs.onRemoved.addListener(windowClosed);

onLock.add(() => { api.runtime.sendMessage({ event: 'locked' }).catch(() => undefined); });
