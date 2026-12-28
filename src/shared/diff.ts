/** What changes between the event a key has now and the one that would replace it. */
import { normUrl, readServers } from './lists';
import { count, isHexKey, plain, shortNpub } from './text';
import type { Diff, DiffItem, NostrEvent } from './types';

const SHOWN = 30;
type Entry = { label: string; value: string };
type Body = Pick<NostrEvent, 'tags' | 'content'>;

const usage = (markers: string[]): string => {
	const reads = markers.some(m => m != 'write'), writes = markers.some(m => m != 'read');
	return reads && writes ? 'read and write' : reads ? 'read only' : 'write only';
};

const profileEntries = (content: string): Map<string, Entry> => {
	const entries = new Map<string, Entry>();
	let data: unknown = null;
	try { data = JSON.parse(content || '{}'); } catch { /* not a profile, so it has no fields */ }
	if (!data || typeof data != 'object' || Array.isArray(data)) return entries;
	for (const [field, value] of Object.entries(data)) {
		if (value === '' || value == null) continue;
		entries.set(field, { label: plain(field, 60), value: typeof value == 'string' ? value : JSON.stringify(value) });
	}
	return entries;
};

const tagEntries = (kind: number, tags: string[][]): Map<string, Entry> => {
	const entries = new Map<string, Entry>();
	const markers = new Map<string, string[]>();
	for (const [name = '', value = '', ...rest] of tags) {
		const isUrl = ['r', 'relay', 'server'].includes(name);
		const label = name == 'p' && isHexKey(value) ? shortNpub(value) : isUrl ? plain(value, 200) : plain(`${name} ${value}`, 200);
		const key = JSON.stringify([name, isUrl ? normUrl(value) : value]);
		// A relay can be there twice, once to read and once to write.
		if (kind == 10002 && name == 'r') markers.set(key, [...markers.get(key) || [], rest[0] || '']);
		entries.set(key, { label, value: markers.has(key) ? usage(markers.get(key)!) : rest.join(' ') });
	}
	return entries;
};

/** What the content of each kind is, in words. In the lists of NIP-51 it is the part that only its owner can read. */
const partOf = (kind: number): string => kind == 3 ? 'The old relay data inside the list' : [10002, 10050, 10063].includes(kind) ? 'The text of the event' : 'The private part of the list';

const warnProfile = (fields: number, tags: number, left: number): string => {
	const what = [fields ? count(fields, 'field') : '', tags ? count(tags, 'tag') : ''].filter(Boolean).join(' and ');
	if (fields && !left) return `This empties your profile.${tags ? ` It also removes ${count(tags, 'tag')}.` : ''}`;
	return what ? `This removes ${what} from your profile.` : '';
};

const warnList = (kind: number, removed: number, before: number, after: number): string => {
	if (!removed) return '';
	const what = after == 0 ? `This empties the list. It has ${count(before, 'entry', 'entries')} now.`
		: kind == 3 ? `This removes ${removed.toLocaleString('en')} of the ${before.toLocaleString('en')} entries in your follow list.`
		: `This removes ${kind == 10002 || kind == 10050 ? count(removed, 'relay') : kind == 10063 ? count(removed, 'file server') : count(removed, 'entry', 'entries')}.`;
	const why = kind == 10002 ? ' People who look for you there will stop finding your notes.'
		: kind == 10050 ? ' Private messages sent there will not reach you.'
		: kind == 10063 ? ' Apps will stop looking for your files there.' : '';
	return what + why;
};

/** Apps upload to the first file server, so another order is a change although nothing comes or goes. */
const orderOf = (kind: number, before: Body | null | undefined, after: Body): { moved: boolean; first: string; was: string } => {
	const read = (event?: Body | null): string[] => kind == 10063 && event ? [...new Set(readServers(event).map(normUrl))] : [];
	const old = read(before), next = read(after);
	const moved = old.filter(url => next.includes(url)).join(' ') != next.filter(url => old.includes(url)).join(' ');
	return { moved, first: old.length && next.length && old[0] != next[0] ? next[0] : '', was: old[0] || '' };
};

const compareEvents = (kind: number, before: Body | null | undefined, after: Body): Diff => {
	// The tags of a profile are entries of their own, apart from its fields.
	const read = (event: Body): Map<string, Entry> => kind == 0 ? new Map([...profileEntries(event.content), ...[...tagEntries(kind, event.tags)].map(([key, entry]): [string, Entry] => [`tag ${key}`, entry])]) : tagEntries(kind, event.tags);
	const old = before ? read(before) : new Map<string, Entry>();
	const next = read(after);
	const removed: DiffItem[] = [], added: DiffItem[] = [], changed: DiffItem[] = [];
	const detail = (entry: Entry): string => kind == 0 || kind == 10002 ? plain(entry.value, 160) : '';
	for (const [key, entry] of old) if (!next.has(key)) removed.push({ sign: '-', label: entry.label, detail: detail(entry) });
	for (const [key, entry] of next) {
		const was = old.get(key);
		if (!was) added.push({ sign: '+', label: entry.label, detail: detail(entry) });
		else if (was.value != entry.value) changed.push({ sign: '~', label: entry.label, detail: `${plain(was.value, 120) || 'nothing'} → ${plain(entry.value, 120) || 'nothing'}` });
	}
	const { moved, first, was } = orderOf(kind, before, after);
	const order: DiffItem[] = moved ? [{ sign: '~', label: plain(readServers(after)[0], 200), detail: 'New order. Apps upload to the first one' }] : [];
	// What is lost goes first, so it is never the part cut off.
	const items = [...removed, ...order, ...changed, ...added];
	const was0 = before?.content || '';
	const hidden = kind == 0 || was0 == after.content ? '' : !was0 ? 'added' : after.content == '' ? 'removed' : 'changed';
	const part = partOf(kind);
	// A field can have a space in its name, but not the bracket that the key of a tag begins with.
	const isTag = (key: string): boolean => kind == 0 && key.startsWith('tag [');
	const lost = [...old.keys()].filter(key => !next.has(key));
	const lostTags = lost.filter(isTag).length;
	const warning = [
		kind == 0 ? warnProfile(lost.length - lostTags, lostTags, [...next.keys()].filter(key => !isTag(key)).length) : warnList(kind, removed.length, old.size, next.size),
		first && `Your uploads will go to ${plain(first, 200)} first, and not to ${plain(was, 200)}.`,
		hidden == 'removed' && `This removes ${part[0].toLowerCase()}${part.slice(1)}.`,
	].filter(Boolean).join(' ');
	return {
		kept: old.size - removed.length - changed.length,
		added: added.length, removed: removed.length, changed: changed.length,
		before: old.size, after: next.size,
		items: items.slice(0, SHOWN), more: Math.max(0, items.length - SHOWN),
		warning, hidden, part, moved,
		same: !!before && before.content == after.content && JSON.stringify(before.tags) == JSON.stringify(after.tags),
	};
};

/** Nothing that matters changes. Another way to write the same address doesn't count. */
const isSame = (diff: Diff): boolean => !diff.added && !diff.removed && !diff.changed && !diff.hidden && !diff.moved;

export { compareEvents, isSame };
