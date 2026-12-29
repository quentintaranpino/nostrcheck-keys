/** The popup. Your identity, your keys, your lists and what sites may do. */
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { npub, shortNpub } from '../shared/text';
import { api, call, Top, Unlock } from './parts';
import type { AppState } from '../shared/types';
import { IdentityTab } from './identity';
import { Forgot, KeyForm, KeysTab } from './keys';
import { ListsTab } from './lists';
import { SettingsPage, SitesTab } from './sites';

const TABS = [['identity', 'Identity'], ['keys', 'Keys'], ['lists', 'Relays & files'], ['sites', 'Sites']] as const;
type Page = typeof TABS[number][0] | 'add' | 'settings';

const Menu = ({ state, go, reload }: { state: AppState; go: (page: Page) => void; reload: () => Promise<void> }) => {
	const [open, setOpen] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	const button = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		if (!open) return;
		box.current?.querySelector('button')?.focus();
		const away = (event: Event): void => { if (!box.current?.contains(event.target as Node) && !button.current?.contains(event.target as Node)) setOpen(false); };
		document.addEventListener('pointerdown', away);
		return () => document.removeEventListener('pointerdown', away);
	}, [open]);
	const active = state.keys.find(k => k.pubkey == state.active);
	const pick = (run: () => unknown): void => { setOpen(false); run(); };
	return <>
		<button ref={button} type="button" class="switch" aria-expanded={open} aria-label={`Key in use ${active?.name}. Change key or open settings`} onClick={() => setOpen(!open)}><span>{active?.name}</span></button>
		<button type="button" class="btn sm" onClick={async () => { await call('lock'); await reload(); }}>Lock</button>
		{open && <div class="menu" ref={box} onKeyDown={event => { if (event.key == 'Escape') { event.preventDefault(); setOpen(false); button.current?.focus(); } }}>
			{state.keys.map(key => <button type="button" key={key.pubkey} aria-current={key.pubkey == state.active} onClick={() => pick(async () => { await call('key.use', { pubkey: key.pubkey }); await reload(); })}><span class="grow">{key.name}<span class="hint mono">{shortNpub(key.pubkey)}</span></span>{key.pubkey == state.active && <span class="hint">In use</span>}</button>)}
			<hr />
			<button type="button" onClick={() => pick(() => go('add'))}>Add a key</button>
			<button type="button" onClick={() => pick(() => go('settings'))}>Settings</button>
		</div>}
	</>;
};

const App = () => {
	const [state, setState] = useState<AppState | null>(null);
	const [page, setPage] = useState<Page>('identity');
	const [forgot, setForgot] = useState(false);
	const reload = async (): Promise<void> => { setState(await call<AppState>('state')); };
	useEffect(() => {
		reload();
		api.runtime.onMessage.addListener((message: { event?: string }) => { if (message.event == 'locked') reload(); });
	}, []);

	if (!state) return <Top title="nostrcheck keys" />;
	if (!state.keys.length) return <><Top title="nostrcheck keys" /><main class="body"><KeyForm first onDone={reload} /></main></>;
	if (state.locked) return <>
		<Top title="nostrcheck keys"><span>Locked</span></Top>
		{forgot ? <main class="body"><Forgot keys={state.keys} onDone={async () => { setForgot(false); setPage('identity'); await reload(); }} onCancel={() => setForgot(false)} /></main> : <main class="body center">
			<Unlock keys={state.keys.length} onOpen={reload} />
			<p class="hint">It locks again after {state.settings.lockMinutes} minutes without use, and when the browser closes.</p>
			<button type="button" class="btn sm" onClick={() => setForgot(true)}>Forgot the password?</button>
		</main>}
	</>;

	const active = state.keys.find(k => k.pubkey == state.active) || state.keys[0];
	return <>
		<Top title="nostrcheck keys"><Menu state={state} go={setPage} reload={reload} /></Top>
		<main class="body" id="panel" key={`${page} ${active.pubkey}`}>
			{page == 'identity' && <IdentityTab active={active} npub={npub(active.pubkey)} go={setPage} />}
			{page == 'keys' && <KeysTab state={state} reload={reload} add={() => setPage('add')} />}
			{page == 'lists' && <ListsTab />}
			{page == 'sites' && <SitesTab keys={state.keys} />}
			{page == 'settings' && <SettingsPage settings={state.settings} reload={reload} />}
			{page == 'add' && <KeyForm onDone={async () => { await reload(); setPage('keys'); }} />}
		</main>
		<nav class="tabs" role="tablist" aria-label="Sections">
			{TABS.map(([id, label]) => <button type="button" role="tab" key={id} aria-selected={page == id} aria-controls="panel" onClick={() => setPage(id)}>{label}</button>)}
		</nav>
	</>;
};

render(<App />, document.getElementById('app')!);
