/** What each kind of event is, in words, and how careful to be with it. */
const TITLES: Record<number, string> = {
	0: 'Replace your profile',
	1: 'Publish a note',
	3: 'Replace the list of people you follow',
	4: 'Send a private message',
	5: 'Ask for things you published to be deleted',
	6: 'Repost a note',
	7: 'React to something',
	13: 'Send a private message',
	16: 'Repost something',
	62: 'Erase everything from relays',
	1059: 'Send a private message',
	1063: 'Publish a file',
	1111: 'Publish a comment',
	1311: 'Write in a live chat',
	1984: 'Report someone or something',
	9734: 'Ask for a zap invoice',
	10000: 'Replace your mute list',
	10001: 'Replace your pinned notes',
	10002: 'Replace your relay list',
	10003: 'Replace your bookmarks',
	10050: 'Replace your private message relays',
	10063: 'Replace your file server list',
	22242: 'Sign in to a relay',
	24242: 'Use a file server',
	27235: 'Sign in to a web address',
	30023: 'Publish an article',
};

const NAMES: Record<number, string> = {
	0: 'Profile', 1: 'Notes', 3: 'Follow list', 6: 'Reposts', 7: 'Reactions', 16: 'Reposts of other things', 10000: 'Mute list', 10001: 'Pinned notes', 10003: 'Bookmarks', 30023: 'Article', 1111: 'Comments', 1311: 'Live chat', 10002: 'Relay list', 10050: 'Private message relays', 10063: 'File server list',
};

/** The only kinds a site can be allowed to sign without asking. Each one adds something and replaces nothing. */
const LOW_RISK = new Set([1, 6, 7, 16, 1111, 1311]);

/** Named lists that replace the one with the same name. */
const NAMED_LISTS = new Set([30000, 30002, 30003, 30004, 30005, 30006, 30007, 30015, 30030, 39089]);

const isReplaceable = (kind: number): boolean => kind == 0 || kind == 3 || (kind >= 10000 && kind < 20000);
const isAddressable = (kind: number): boolean => kind >= 30000 && kind < 40000;
/** Kinds whose current copy has to be read before signing another. */
const needsCompare = (kind: number): boolean => isReplaceable(kind) || NAMED_LISTS.has(kind);

const kindTitle = (kind: number): string => TITLES[kind] || (NAMED_LISTS.has(kind) ? 'Replace one of your lists' : 'Sign something this extension does not know');
const kindName = (kind: number): string => NAMES[kind] || `Kind ${kind}`;
const isKnown = (kind: number): boolean => kind in TITLES || NAMED_LISTS.has(kind);

export { LOW_RISK, isAddressable, isKnown, isReplaceable, kindName, kindTitle, needsCompare };
