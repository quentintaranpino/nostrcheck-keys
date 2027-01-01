/** Where the signing window goes. The place and size the person left it with, or else the corner by the toolbar.
 * Firefox for Android has no windows, so there it is a tab and its id is the one of the tab. */
import type { Place } from '../shared/types';
import { api } from './api';
import { change, read } from './store';

interface Bounds { state?: string; left?: number; top?: number; width?: number; height?: number }

const hasWindows = (): boolean => !!api.windows;

const WIDTH = 380, HEIGHT = 580, MARGIN = 16, TOOLBAR = 88;

const cornerOf = (browser: Bounds): Partial<Place> => browser.left == undefined || browser.top == undefined || !browser.width ? {}
	: { left: Math.max(browser.left, browser.left + browser.width - WIDTH - MARGIN), top: browser.top + TOOLBAR };

const remember = async (bounds: Bounds): Promise<void> => {
	const { state = 'normal', left, top, width, height } = bounds;
	// A minimized or full screen window says nothing about where to put the next one.
	if (state != 'normal' || left == undefined || top == undefined || !width || !height || width < 300 || height < 300) return;
	await change('place', () => ({ left, top, width, height }));
};

const openAt = async (url: string): Promise<number | null> => {
	if (!hasWindows()) return (await api.tabs.create({ url, active: true })).id ?? null;
	const saved = await read('place');
	const browser = saved ? {} : await api.windows.getLastFocused().catch(() => ({}));
	const base = { url, type: 'popup' as const, focused: true, width: WIDTH, height: HEIGHT };
	// The browser refuses a place that is out of the screen, like the one of a monitor that is gone.
	const created = await api.windows.create({ ...base, ...(saved || cornerOf(browser)) }).catch(() => api.windows.create(base));
	return created?.id ?? null;
};

/** Which one a page is in. */
const placeOf = (tab?: chrome.tabs.Tab): number | undefined => hasWindows() ? tab?.windowId : tab?.id;

/** `back` is the tab that asked. */
const closeAt = async (id: number, back?: number): Promise<void> => {
	if (!hasWindows()) {
		if (back != undefined) await api.tabs.update(back, { active: true }).catch(() => undefined);
		await api.tabs.remove(id).catch(() => undefined);
		return;
	}
	// Firefox doesn't tell when a window moves, so its place is also read here.
	await api.windows.get(id).then(remember).catch(() => undefined);
	await api.windows.remove(id).catch(() => undefined);
};

/** A tab can be left behind with the request in it. A window stays in sight. */
const comeBack = async (id: number): Promise<void> => { if (!hasWindows()) await api.tabs.update(id, { active: true }).catch(() => undefined); };

export { closeAt, comeBack, cornerOf, hasWindows, openAt, placeOf, remember };
