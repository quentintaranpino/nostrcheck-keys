interface NostrEvent { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string }
interface Template { kind: number; tags: string[][]; content: string; created_at: number }

/** What a page can ask for, already checked. */
type Call =
	| { method: 'getPublicKey' }
	| { method: 'getRelays' }
	| { method: 'signEvent'; event: Template; pubkey: string }
	| { method: 'nip04.encrypt' | 'nip04.decrypt' | 'nip44.encrypt' | 'nip44.decrypt'; peer: string; text: string };

interface StoredKey { pubkey: string; name: string; ncryptsec: string; backedUp: boolean; createdAt: number }
type KeyInfo = Omit<StoredKey, 'ncryptsec'>;
interface Settings { lockMinutes: number; relays: string[] }

/** Where the signing window was left. */
interface Place { left: number; top: number; width: number; height: number }

/** One thing a site may do without asking, until `expires` (seconds). */
interface Grant { origin: string; pubkey: string; what: string; expires: number }

interface DiffItem { sign: '+' | '-' | '~'; label: string; detail: string }
interface Diff { kept: number; added: number; removed: number; changed: number; before: number; after: number; items: DiffItem[]; more: number; warning: string; hidden: '' | 'changed' | 'removed' }

type Compare =
	| { state: 'reading' }
	| { state: 'failed'; answered: number; asked: number }
	| { state: 'ready'; answered: number; asked: number; first: boolean; older: boolean; diff: Diff };

/** What the signing window shows. */
interface PromptRequest { id: string; origin: string; call: Call; as: string; pubkey: string; canRemember: boolean; otherKey: boolean; compare: Compare | null; sameSite: number }
interface PromptView { locked: boolean; waiting: number; request: PromptRequest | null }

interface RelayEntry { url: string; read: boolean; write: boolean; inbox: boolean }
interface Lists { sure: boolean; answered: number; asked: number; relays: RelayEntry[]; servers: string[]; versions: Record<number, string> }
interface Identity extends Lists { name: string; address: string; picture: string; ownAsked: number; ownAnswered: number }
type AddressState = 'yes' | 'no' | 'unknown';

interface AppState { locked: boolean; keys: KeyInfo[]; active: string; settings: Settings }
interface ReviewPart { kind: number; first: boolean; diff: Diff }
interface Review { token: string; parts: ReviewPart[]; answered: number; asked: number }
interface Published { kind: number; accepted: number; asked: number }

export type { AddressState, AppState, Call, Compare, Diff, DiffItem, Grant, Identity, KeyInfo, Lists, NostrEvent, Place, PromptRequest, PromptView, Published, RelayEntry, Review, ReviewPart, Settings, StoredKey, Template };
