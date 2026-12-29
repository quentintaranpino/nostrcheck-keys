/** What each kind of event is, in words, and how careful to be with it. */
import { hasText, t, type Key } from './i18n';

/** The only kinds a site can be allowed to sign without asking. Each one adds something and replaces nothing. */
const LOW_RISK = new Set([1, 6, 7, 16, 1111, 1311]);

/** Named lists that replace the one with the same name. */
const NAMED_LISTS = new Set([30000, 30002, 30003, 30004, 30005, 30006, 30007, 30015, 30030, 39089]);

const isReplaceable = (kind: number): boolean => kind == 0 || kind == 3 || (kind >= 10000 && kind < 20000);
const isAddressable = (kind: number): boolean => kind >= 30000 && kind < 40000;
/** Kinds whose current copy has to be read before signing another. */
const needsCompare = (kind: number): boolean => isReplaceable(kind) || NAMED_LISTS.has(kind);

const textOf = (set: string, kind: number): Key | null => { const key = `${set}.${kind}`; return hasText(key) ? key : null; };

const isKnown = (kind: number): boolean => !!textOf('title', kind) || NAMED_LISTS.has(kind);
const kindTitle = (kind: number): string => t(textOf('title', kind) || (NAMED_LISTS.has(kind) ? 'title.list' : 'title.unknown'));
const kindName = (kind: number): string => t(textOf('name', kind) || 'name.unknown', { kind: String(kind) });
/** One of them, for the list of what was signed. */
const kindNoun = (kind: number): string => { const key = textOf('noun', kind); return key ? t(key) : kindName(kind); };

export { LOW_RISK, isAddressable, isKnown, isReplaceable, kindName, kindNoun, kindTitle, needsCompare };
