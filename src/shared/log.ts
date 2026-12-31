/** What was signed, in words, for the list each site has. */
import { hasText, t, type Key } from './i18n';
import { kindNoun } from './kinds';
import { plain } from './text';
import type { Call, Compare, LogEntry } from './types';

const DAYS = 30;
const MOST = 500;
const HOUR = 3600;
const PRIVATE = new Set([4, 13, 1059]);
const SPOKEN = new Set([1, 1111, 1311]);

const valueOf = (tags: string[][], name: string): string => tags.find(tag => tag[0] == name)?.[1] || '';
const hostOf = (url: string): string => { try { return new URL(url).host; } catch { return ''; } };

const textOf = (call: Call): string => {
	if (call.method != 'signEvent' || PRIVATE.has(call.event.kind)) return '';
	const { kind, tags, content } = call.event;
	if (SPOKEN.has(kind)) return plain(content.replace(/\s+/g, ' ').trim(), 80);
	if (kind == 30023) return plain(valueOf(tags, 'title'), 80);
	if (kind == 27235) return plain(hostOf(valueOf(tags, 'u')), 80);
	if (kind == 22242) return plain(hostOf(valueOf(tags, 'relay')), 80);
	if (kind == 24242) return plain(valueOf(tags, 't'), 40);
	return '';
};

const whatOf = (call: Call): Pick<LogEntry, 'what' | 'kind'> => ({
	what: call.method == 'signEvent' ? 'sign' : call.method.endsWith('.encrypt') ? 'encrypt' : call.method.endsWith('.decrypt') ? 'decrypt' : 'key',
	kind: call.method == 'signEvent' ? call.event.kind : -1,
});

const entryOf = (origin: string, call: Call, how: LogEntry['how'], compare: Compare | null, at: number): LogEntry => ({
	at, origin, how, times: 1,
	...whatOf(call),
	text: textOf(call),
	...(compare?.state == 'ready' ? { diff: [compare.diff.removed, compare.diff.added, compare.diff.changed] as [number, number, number] } : {}),
});

const recent = (entries: LogEntry[], now: number): LogEntry[] => entries.filter(entry => entry.at > now - DAYS * 86400 && entry.at <= now + HOUR);

/** Newest first. The same thing again within the hour, with nothing to tell it apart, only adds to the count. */
const addEntry = (entries: LogEntry[], entry: LogEntry): LogEntry[] => {
	const kept = recent(entries, entry.at);
	const [last] = kept;
	if (last && !last.text && !entry.text && !last.diff && !entry.diff && last.origin == entry.origin && last.what == entry.what && last.kind == entry.kind && last.how == entry.how && entry.at - last.at < HOUR) return [{ ...last, at: entry.at, times: last.times + 1 }, ...kept.slice(1)];
	return [entry, ...kept].slice(0, MOST);
};

const nounOf = (entry: Pick<LogEntry, 'what' | 'kind'>): string => entry.what == 'sign' ? kindNoun(entry.kind) : t(`noun.${entry.what}`);

const titleOf = (entry: LogEntry): string => {
	const what = nounOf(entry);
	if (entry.diff) {
		const [fewer, more, changed] = entry.diff;
		const text = [fewer && t('log.fewer', { n: fewer }), more && t('log.more', { n: more }), changed && t('log.changed', { n: changed })].filter(Boolean).join(', ');
		return text ? t('log.detail', { what, text }) : what;
	}
	if (entry.text) return t(SPOKEN.has(entry.kind) ? 'log.quote' : 'log.detail', { what, text: entry.text });
	return entry.times > 1 ? t('log.times', { what, n: entry.times }) : what;
};

// The ones that are the same thing to whoever reads it.
const SAME: Record<number, number> = { 13: 4, 1059: 4, 16: 6 };
const manyOf = (kind: number): Key | null => { const key = `many.${SAME[kind] ?? kind}`; return hasText(key) ? key : null; };

/** What was signed, as in "3 notes, 1 reaction". What got a no is not signed. */
const summary = (entries: LogEntry[]): string => {
	const totals = new Map<Key, number>();
	let rest = 0;
	for (const { what, how, kind, times } of entries) {
		if (what != 'sign' || how == 'no') continue;
		const key = manyOf(kind);
		if (key) totals.set(key, (totals.get(key) || 0) + times); else rest += times;
	}
	const all = [...totals].sort((a, b) => b[1] - a[1]);
	rest += all.slice(3).reduce((sum, [, times]) => sum + times, 0);
	return [...all.slice(0, 3).map(([key, n]) => t(key, { n })), rest && t('log.rest', { n: rest })].filter(Boolean).join(', ');
};

export { DAYS, addEntry, entryOf, nounOf, recent, summary, titleOf, whatOf };
