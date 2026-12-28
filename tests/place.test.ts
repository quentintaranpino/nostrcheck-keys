import { afterEach, expect, test, vi } from 'vitest';
import { cornerOf, openAt, remember } from '../src/background/place';
import { read } from '../src/background/store';

afterEach(() => { vi.restoreAllMocks(); });

test('by the toolbar the first time, then where it was left', async () => {
	const create = vi.spyOn(chrome.windows, 'create');
	vi.spyOn(chrome.windows, 'getLastFocused').mockResolvedValue({ left: 100, top: 50, width: 1200, height: 800 } as never);
	await openAt('prompt.html');
	expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ left: 904, top: 138, width: 380 }));
	await remember({ state: 'normal', left: -900, top: 40, width: 420, height: 600 });
	await openAt('prompt.html');
	expect(create).toHaveBeenLastCalledWith(expect.objectContaining({ left: -900, top: 40, width: 420, height: 600 }));
});

test('a place out of the screen is not used', async () => {
	await remember({ left: 9000, top: 9000, width: 420, height: 600 });
	const create = vi.spyOn(chrome.windows, 'create').mockRejectedValueOnce(new Error('Invalid value for bounds'));
	expect(await openAt('prompt.html')).toBe(1);
	expect(create.mock.lastCall?.[0]).not.toHaveProperty('left');
});

test('only a normal window is remembered', async () => {
	for (const state of ['minimized', 'maximized', 'fullscreen']) await remember({ state, left: 1, top: 1, width: 500, height: 500 });
	await remember({ left: 1, top: 1, width: 50, height: 50 });
	expect(await read('place')).toBe(null);
	expect(cornerOf({})).toEqual({});
});
