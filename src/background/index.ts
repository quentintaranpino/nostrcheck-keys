import { isOwnPage } from '../shared/validate';
import { t } from '../shared/i18n';
import { api } from './api';
import { internal } from './internal';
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

// Reading the session closes it when its time has passed.
api.alarms.onAlarm.addListener(alarm => { if (alarm.name == ALARM) session(); });

// Some browsers go on in the background after the last window closes.
api.windows.onRemoved.addListener(async id => {
	windowClosed(id);
	if (!(await api.windows.getAll()).length && !await isLocked()) await lock();
});

// Not in Firefox.
api.windows.onBoundsChanged?.addListener(windowMoved);

onLock.add(() => { api.runtime.sendMessage({ event: 'locked' }).catch(() => undefined); });
