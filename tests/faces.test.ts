import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { read } from '../src/background/store';
import * as vault from '../src/background/vault';

const readLatest = vi.fn();
vi.mock('../src/background/relays', () => ({ readLatest }));

const MINUTE = 60 * 1000;
const profile = (picture: string, banner = '') => ({ events: new Map([[0, { kind: 0, content: JSON.stringify({ picture, banner }), tags: [], created_at: 1 }]]), trust: () => 'sure' });
let faces: typeof import('../src/background/faces');
let pubkey = '';
const downloads = vi.fn();
const later = (ms: number): void => { vi.setSystemTime(Date.now() + ms); };

beforeEach(async () => {
	await vault.create('Test', 'a password for tests');
	pubkey = await read('active');
	vi.useFakeTimers({ toFake: ['Date'] });
	vi.resetModules();
	faces = await import('../src/background/faces');
	readLatest.mockReset().mockResolvedValue(profile('https://a.example/1.webp'));
	downloads.mockReset().mockImplementation(async () => ({ ok: true, headers: new Headers(), blob: async () => new Blob(['x']) }));
	vi.stubGlobal('fetch', downloads);
	vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: () => undefined }));
	vi.stubGlobal('OffscreenCanvas', class { getContext() { return { drawImage: () => undefined }; } async convertToBlob() { return new Blob([String(downloads.mock.calls.length)]); } });
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

test('the relays are asked once a minute at most, and the picture is downloaded when it changes', async () => {
	await faces.refreshFace(pubkey);
	await faces.refreshFace(pubkey);
	expect(readLatest).toHaveBeenCalledTimes(1);
	later(MINUTE);
	await faces.refreshFace(pubkey);
	expect(readLatest).toHaveBeenCalledTimes(2);
	expect(downloads).toHaveBeenCalledTimes(1);
	readLatest.mockResolvedValue(profile('https://a.example/2.webp'));
	later(MINUTE);
	await faces.refreshFace(pubkey);
	expect(downloads).toHaveBeenCalledTimes(2);
	expect((await read('faces'))[pubkey].url).toBe('https://a.example/2.webp');
});

test('the same address is downloaded again after some hours, and the old one stays if it fails', async () => {
	await faces.refreshFace(pubkey);
	const { small } = (await read('faces'))[pubkey];
	later(12 * 60 * MINUTE);
	downloads.mockRejectedValueOnce(new Error('no'));
	await faces.refreshFace(pubkey);
	expect(downloads).toHaveBeenCalledTimes(2);
	expect((await read('faces'))[pubkey].small).toBe(small);
	later(12 * 60 * MINUTE);
	await faces.refreshFace(pubkey);
	expect((await read('faces'))[pubkey].small).not.toBe(small);
});

test('the banner is kept too, and a new one does not download the picture again', async () => {
	readLatest.mockResolvedValue(profile('https://a.example/1.webp', 'https://a.example/b1.webp'));
	await faces.refreshFace(pubkey);
	expect((await vault.state()).keys[0].banner).toMatch(/^data:image\/webp/);
	readLatest.mockResolvedValue(profile('https://a.example/1.webp', 'https://a.example/b2.webp'));
	later(MINUTE);
	await faces.refreshFace(pubkey);
	expect(downloads.mock.calls.map(([url]) => url)).toEqual(['https://a.example/1.webp', 'https://a.example/b1.webp', 'https://a.example/b2.webp']);
	await vault.lock();
	expect((await vault.state()).keys[0].banner).toBe('');
});
