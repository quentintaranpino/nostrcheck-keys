/** What changes between the event a key has now and the one that would replace it. */
import { normUrl } from './lists';
import { count, isHexKey, plain, shortNpub } from './text';
import type { Diff, DiffItem, NostrEvent } from './types';

const SHOWN = 30;
type Entry = { label: string; value: string };

const usage = (marker?: string): string => marker == 'read' ? 'read only' : marker == 'write' ? 'write only' : 'read and write';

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
	for (const [name = '', value = '', ...rest] of tags) {
		const isUrl = ['r', 'relay', 'server'].includes(name);
		const label = name == 'p' && isHexKey(value) ? shortNpub(value) : isUrl ? plain(value, 200) : plain(`${name} ${value}`, 200);
		entries.set(`${name} ${isUrl ? normUrl(value) : value}`, { label, value: kind == 10002 && name == 'r' ? usage(rest[0]) : rest.join(' ') });
	}
	return entries;
};

const warn = (kind: number, removed: number, before: number, after: number): string => {
	if (!removed) return '';
	if (kind == 0) return after == 0 ? 'This empties your profile.' : `This removes ${count(removed, 'field')} from your profile.`;
	const what = after == 0 ? `This empties the list. It has ${count(before, 'entry', 'entries')} now.`
		: kind == 3 ? `This removes ${removed.toLocaleString('en')} of the ${before.toLocaleString('en')} entries in your follow list.`
		: `This removes ${kind == 10002 || kind == 10050 ? count(removed, 'relay') : kind == 10063 ? count(removed, 'file server') : count(removed, 'entry', 'entries')}.`;
	const why = kind == 10002 ? ' People who look for you there will stop finding your notes.'
		: kind == 10050 ? ' Private messages sent there will not reach you.'
		: kind == 10063 ? ' Apps will stop looking for your files there.' : '';
	return what + why;
};

const compareEvents = (kind: number, before: Pick<NostrEvent, 'tags' | 'content'> | null | undefined, after: Pick<NostrEvent, 'tags' | 'content'>): Diff => {
	const read = (event: Pick<NostrEvent, 'tags' | 'content'>): Map<string, Entry> => kind == 0 ? profileEntries(event.content) : tagEntries(kind, event.tags);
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
	// What is lost goes first, so it is never the part cut off.
	const items = [...removed, ...changed, ...added];
	const hidden = kind == 0 || !before || before.content == after.content ? '' : after.content == '' ? 'removed' : 'changed';
	return {
		kept: old.size - removed.length - changed.length,
		added: added.length, removed: removed.length, changed: changed.length,
		before: old.size, after: next.size,
		items: items.slice(0, SHOWN), more: Math.max(0, items.length - SHOWN),
		warning: warn(kind, removed.length, old.size, next.size) || (hidden == 'removed' ? 'This removes the private part of the list.' : ''),
		hidden,
	};
};

const isSame = (diff: Diff): boolean => !diff.added && !diff.removed && !diff.changed && !diff.hidden;

export { compareEvents, isSame };
