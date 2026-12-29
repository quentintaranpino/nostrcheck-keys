/**
 * The picture of each key. It is asked for one key at a time, the one that is being used, because
 * asking for all of them at once would tell the relays that they are of the same person.
 */
import { readProfile } from '../shared/lists';
import { api, now } from './api';
import { readLatest } from './relays';
import { change, read } from './store';

const FRESH = 12 * 3600;
const RETRY = 600;
const SIDE = 128;
const BIGGEST = 10 * 1024 * 1024;

const tried = new Map<string, number>();

/** A small copy to keep here, so the signing window shows it and nobody is told when something is signed. */
const shrink = async (url: string): Promise<string> => {
	try {
		const response = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
		if (!response.ok || Number(response.headers.get('content-length')) > BIGGEST) return '';
		const blob = await response.blob();
		if (blob.size > BIGGEST) return '';
		const image = await createImageBitmap(blob);
		const side = Math.min(image.width, image.height);
		const canvas = new OffscreenCanvas(SIDE, SIDE);
		canvas.getContext('2d')!.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
		image.close();
		const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer());
		return `data:image/webp;base64,${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))}`;
	} catch { return ''; }
};

const saveFace = async (pubkey: string, url: string): Promise<void> => {
	const old = (await read('faces'))[pubkey];
	const same = old?.url == url;
	const small = !url ? '' : same && old.small || await shrink(url);
	await change('faces', async faces => (await read('keys')).some(key => key.pubkey == pubkey) ? { ...faces, [pubkey]: { url, small, at: now() } } : faces);
	if (!same || old.small != small) api.runtime.sendMessage({ event: 'faces' })?.catch(() => undefined);
};

/** Asks the relays when what is here is old. Nobody waits for it. */
const refreshFace = async (pubkey: string): Promise<void> => {
	try {
		const face = (await read('faces'))[pubkey];
		if (!pubkey || face && now() - face.at < FRESH || now() - (tried.get(pubkey) || 0) < RETRY) return;
		tried.set(pubkey, now());
		const { events, trust } = await readLatest(pubkey, [0], (await read('settings')).relays);
		if (events.has(0) || trust(0) == 'sure') await saveFace(pubkey, readProfile(events.get(0)).picture);
	} catch { /* the letter, then */ }
};

export { refreshFace, saveFace };
