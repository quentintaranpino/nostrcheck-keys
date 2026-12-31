/**
 * The picture and the banner of each key. They are asked for one key at a time, the one that is being used, because
 * asking for all of them at once would tell the relays that they are of the same person.
 */
import { readProfile } from '../shared/lists';
import { api, now } from './api';
import { readLatest } from './relays';
import { change, read } from './store';

/** Seconds. It is only read when the extension is opened. */
const FRESH = 60;
/** Downloaded again after this, because the picture behind an address can change. */
const AGAIN = 12 * 3600;
const FACE = [128, 128] as const;
// Twice what the popup shows.
const BANNER = [760, 240] as const;
const BIGGEST = 10 * 1024 * 1024;

const tried = new Map<string, number>();

/** A small copy to keep here, so the signing window shows it and nobody is told when something is signed. */
const shrink = async (url: string, [width, height]: readonly [number, number]): Promise<string> => {
	if (!url) return '';
	try {
		const response = await fetch(url, { credentials: 'omit', cache: 'no-cache', referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(10000) });
		if (!response.ok || Number(response.headers.get('content-length')) > BIGGEST) return '';
		const blob = await response.blob();
		if (blob.size > BIGGEST) return '';
		const image = await createImageBitmap(blob);
		const scale = Math.min(image.width / width, image.height / height);
		const [w, h] = [width * scale, height * scale];
		const canvas = new OffscreenCanvas(width, height);
		canvas.getContext('2d')!.drawImage(image, (image.width - w) / 2, (image.height - h) / 2, w, h, 0, 0, width, height);
		image.close();
		const bytes = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/webp', quality: 0.85 })).arrayBuffer());
		return `data:image/webp;base64,${btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''))}`;
	} catch { return ''; }
};

const saveFace = async (pubkey: string, url: string, banner: string): Promise<void> => {
	const old = (await read('faces'))[pubkey];
	const again = now() - (old?.got || 0) >= AGAIN;
	// The one from before stays when the same address fails this time.
	const copy = async (next: string, before: string | undefined, had: string | undefined, size: readonly [number, number]): Promise<string> => next && next == before ? !again && had ? had : await shrink(next, size) || had || '' : shrink(next, size);
	const [small, wide] = await Promise.all([copy(url, old?.url, old?.small, FACE), copy(banner, old?.banner, old?.wide, BANNER)]);
	const face = { url, small, banner, wide, at: now(), got: old && !again ? old.got : now() };
	await change('faces', async faces => (await read('keys')).some(key => key.pubkey == pubkey) ? { ...faces, [pubkey]: face } : faces);
	if (old?.url != url || old.small != small || old.banner != banner || old.wide != wide) api.runtime.sendMessage({ event: 'faces' })?.catch(() => undefined);
};

/** Asks the relays when what is here is old. Nobody waits for it. */
const refreshFace = async (pubkey: string): Promise<void> => {
	try {
		const face = (await read('faces'))[pubkey];
		if (!pubkey || face && now() - face.at < FRESH || now() - (tried.get(pubkey) || 0) < FRESH) return;
		tried.set(pubkey, now());
		const { events, trust } = await readLatest(pubkey, [0], (await read('settings')).relays);
		const { picture, banner } = readProfile(events.get(0));
		if (events.has(0) || trust(0) == 'sure') await saveFace(pubkey, picture, banner);
	} catch { /* the letter, then */ }
};

export { refreshFace, saveFace };
