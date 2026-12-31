interface NostrEvent { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string }
interface Template { kind: number; tags: string[][]; content: string; created_at: number }

/** What a page can ask for, already checked. */
type Call =
	| { method: 'getPublicKey' }
	| { method: 'getRelays' }
	| { method: 'signEvent'; event: Template; pubkey: string }
	| { method: 'nip04.encrypt' | 'nip04.decrypt' | 'nip44.encrypt' | 'nip44.decrypt'; peer: string; text: string };

interface StoredKey { pubkey: string; name: string; ncryptsec: string; backedUp: boolean; createdAt: number; color?: number }
/** `damaged` is only known with the keys open. */
type KeyInfo = Omit<StoredKey, 'ncryptsec' | 'color'> & { damaged: boolean; color: number; picture: string; banner: string };
/** `language` is empty to follow the browser. `ask` is where a request is shown, in the popup of the toolbar or in a window of its own. */
interface Settings { lockMinutes: number; relays: string[]; ask: 'popup' | 'window'; history: boolean; language: string }

/** Where the signing window was left. */
interface Place { left: number; top: number; width: number; height: number }

/** One thing a site may do without asking, from `given` until `expires` (seconds). */
interface Grant { origin: string; pubkey: string; what: string; given?: number; expires: number }

/** `diff` is how many went, came and changed. `how` is whether the person was asked and said yes, it was allowed before, or the person said no. */
interface LogEntry { at: number; origin: string; what: 'sign' | 'encrypt' | 'decrypt' | 'key'; kind: number; text: string; diff?: [number, number, number]; how: 'asked' | 'free' | 'no'; times: number }
type SignedEntry = LogEntry & { pubkey: string };
/** What a site got a no to without anyone being asked. `what` and `kind` as in the log, empty when it made no sense. */
interface Silent { why: 'paused' | 'late' | 'many' | 'invalid' | 'failed'; what: LogEntry['what'] | ''; kind: number; at: number; times: number }
/** `chosen` is when the person picked a key for this site. Otherwise it gets the main one. */
interface SiteView { origin: string; pubkey: string; chosen: boolean; knows: boolean; grants: Grant[]; signed: SignedEntry[]; paused: boolean; silent: Silent[] }
/** `free` is what it does without asking, `uses` how many times it used a key in the days that are kept. */
interface SiteRow { origin: string; pubkey: string; free: string[]; sees: boolean; last: number; uses: number; paused: boolean }

interface DiffItem { sign: '+' | '-' | '~'; label: string; detail: string }
/** `part` is what the content is called, `moved` is another order of file servers, `same` is not a letter of difference. */
interface Diff { kept: number; added: number; removed: number; changed: number; before: number; after: number; items: DiffItem[]; more: number; warning: string; hidden: '' | 'added' | 'changed' | 'removed'; part: string; moved: boolean; same: boolean }

/** How many relays answered. `weak` is when a newer copy could be on the ones that did not. */
interface Heard { answered: number; asked: number; ownAnswered: number; ownAsked: number; weak: boolean }

type Compare =
	| { state: 'reading' }
	| { state: 'failed'; answered: number; asked: number }
	| { state: 'ready'; heard: Heard; first: boolean; older: boolean; ahead: boolean; diff: Diff };

/** What the signing window shows. `from` is the name of the key the site had, when it asks for another. `names` is of who the event is for. */
interface PromptRequest { id: string; origin: string; call: Call; as: string; picture: string; color: number; pubkey: string; canRemember: boolean; canAll: boolean; otherKey: boolean; from: string; names: Record<string, string>; compare: Compare | null; sameSite: number }
/**
 * `small` is a copy kept here, empty when the place of the picture doesn't let it be read. The banner is kept the same way.
 * `at` is when the relays were asked, `got` when the pictures themselves were downloaded.
 */
interface Face { url: string; small: string; at: number; got?: number; banner?: string; wide?: string }
interface PromptView { language: string; locked: boolean; waiting: number; request: PromptRequest | null }

interface RelayEntry { url: string; read: boolean; write: boolean; inbox: boolean }
/** `partly` is when the starting relays answered and the ones of the person did not. */
type Trust = 'sure' | 'partly' | 'no';
interface Lists { sure: boolean; trust: { relays: Trust; servers: Trust }; quiet: string[]; answered: number; asked: number; relays: RelayEntry[]; servers: string[]; versions: Record<number, string> }
interface Identity extends Lists { name: string; address: string; about: string; picture: string; ownAsked: number; ownAnswered: number }
type AddressState = 'yes' | 'no' | 'unknown';
/** What was read last, shown while it is read again. */
interface Seen { identity: Identity; address: AddressState | null }

/** `seen` is of the key in use, and empty while it is locked. */
interface AppState { seen: Seen | null; locked: boolean; keys: KeyInfo[]; active: string; settings: Settings }
interface ReviewPart { kind: number; first: boolean; ahead: boolean; diff: Diff }
interface Review { token: string; parts: ReviewPart[]; heard: Heard }
interface Published { kind: number; accepted: number; asked: number }

export type { Seen, Face, AddressState, AppState, Call, Compare, Diff, DiffItem, Grant, Heard, Identity, KeyInfo, Lists, LogEntry, NostrEvent, Place, PromptRequest, PromptView, Published, RelayEntry, Review, ReviewPart, Settings, SignedEntry, Silent, SiteRow, SiteView, StoredKey, Template, Trust };
