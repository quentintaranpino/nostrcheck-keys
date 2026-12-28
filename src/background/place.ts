/** Where the signing window goes. The place and size the person left it with, or else the corner by the toolbar. */
import type { Place } from '../shared/types';
import { api } from './api';
import { change, read } from './store';

interface Bounds { state?: string; left?: number; top?: number; width?: number; height?: number }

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
	const saved = await read('place');
	const browser = saved ? {} : await api.windows.getLastFocused().catch(() => ({}));
	const base = { url, type: 'popup' as const, focused: true, width: WIDTH, height: HEIGHT };
	// The browser refuses a place that is out of the screen, like the one of a monitor that is gone.
	const created = await api.windows.create({ ...base, ...(saved || cornerOf(browser)) }).catch(() => api.windows.create(base));
	return created?.id ?? null;
};

export { cornerOf, openAt, remember };
