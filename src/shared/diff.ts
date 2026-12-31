/** What changes between the event a key has now and the one that would replace it. */
import { t } from './i18n';
import { normUrl, readServers } from './lists';
import { isHexKey, plain, shortNpub } from './text';
import type { Diff, DiffItem, NostrEvent } from './types';

const SHOWN = 30;
type Entry = { label: string; value: string };
type Body = Pick<NostrEvent, 'tags' | 'content'>;

const usage = (markers: string[]): string => {
	const reads = markers.some(m => m != 'write'), writes = markers.some(m => m != 'read');
	return t(reads && writes ? 'diff.read-write' : reads ? 'diff.read' : 'diff.write');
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
const partOf = (kind: number): string => t(kind == 3 ? 'part.follows' : [10002, 10050, 10063].includes(kind) ? 'part.text' : 'part.private');

const warnProfile = (fields: number, tags: number, left: number): string => {
	const emptied = fields && !left;
	return [emptied && t('lost.profile'), !emptied && fields && t('lost.fields', { n: fields }), tags && t('lost.tags', { n: tags })].filter(Boolean).join(' ');
};

const warnList = (kind: number, removed: number, before: number, after: number): string => {
	if (!removed) return '';
	const what = after == 0 ? t('lost.all', { n: before })
		: kind == 3 ? t('lost.follows', { n: removed, all: before })
		: t(kind == 10002 || kind == 10050 ? 'lost.relays' : kind == 10063 ? 'lost.servers' : 'lost.entries', { n: removed });
	const why = kind == 10002 ? t('lost.relays.why') : kind == 10050 ? t('lost.inbox.why') : kind == 10063 ? t('lost.servers.why') : '';
	return why ? `${what} ${why}` : what;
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
		else if (was.value != entry.value) changed.push({ sign: '~', label: entry.label, detail: t('diff.was', { before: plain(was.value, 120) || t('diff.empty'), after: plain(entry.value, 120) || t('diff.empty') }) });
	}
	const { moved, first, was } = orderOf(kind, before, after);
	const order: DiffItem[] = moved ? [{ sign: '~', label: plain(readServers(after)[0], 200), detail: t('diff.order') }] : [];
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
		first && t('lost.first', { now: plain(first, 200), before: plain(was, 200) }),
		hidden == 'removed' && t('part.lost', { part }),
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

/** Most of a list, or all that was private in it, goes away. A single unfollow doesn't count, or people would stop reading the warning. */
const isGrave = (kind: number, diff: Diff): boolean => diff.removed > 0 && (diff.after == 0 || diff.removed >= 10 && diff.removed * 2 >= diff.before) || diff.hidden == 'removed' && kind != 3;

export { compareEvents, isGrave, isSame };
