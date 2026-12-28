import { isOwnPage } from '../shared/validate';
import { api } from './api';
import { internal } from './internal';
import { pagePort, promptPort, windowClosed } from './requests';
import { ALARM, isLocked, lock, onLock, session } from './vault';

const ownPage = (sender?: chrome.runtime.MessageSender): boolean => isOwnPage(sender, api.runtime.id, api.runtime.getURL(''));

// The default, said out loud. Content scripts can't read the session.
api.storage.session.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' });

api.runtime.onConnect.addListener(port => {
	if (port.name == 'page') pagePort(port);
	else if (port.name == 'prompt' && ownPage(port.sender)) promptPort(port);
	else port.disconnect();
});

api.runtime.onMessage.addListener((message, sender, reply) => {
	if (!ownPage(sender)) return false;
	internal(message).then(data => reply({ data }), error => reply({ error: error instanceof Error ? error.message : 'Something went wrong.' }));
	return true;
});

// Reading the session closes it when its time has passed.
api.alarms.onAlarm.addListener(alarm => { if (alarm.name == ALARM) session(); });

// Some browsers go on in the background after the last window closes.
api.windows.onRemoved.addListener(async id => {
	windowClosed(id);
	if (!(await api.windows.getAll()).length && !await isLocked()) await lock();
});

onLock.add(() => { api.runtime.sendMessage({ event: 'locked' }).catch(() => undefined); });
