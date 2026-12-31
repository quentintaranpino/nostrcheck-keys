/** The popup. The site in front and what it can do, who you are, and every site that knows you. */
import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { setLanguage, t } from '../shared/i18n';
import type { AppState, KeyInfo } from '../shared/types';
import { Forgot, KeyForm, KeysTab } from './keys';
import { ListsTab } from './lists';
import { Avatar, Icon, Top, Unlock, api, call, fitPopup, sameVersion, useDrop } from './parts';
import { SettingsPage } from './settings';
import { NoSite, SitePage, SitesTab } from './site';
import { YouTab } from './you';

const TABS = [['site', 'tab.site'], ['sites', 'tab.sites']] as const;
type Page = typeof TABS[number][0] | 'you' | 'keys' | 'save' | 'relays' | 'servers' | 'add' | 'settings';
interface Front { origin: string; tab?: number; icon?: string }

/** The page behind the popup. The browser says which one only when the person opens the popup. */
const frontSite = async (): Promise<Front> => {
	try {
		const [tab] = await api.tabs.query({ active: true, currentWindow: true });
		const { origin, protocol } = new URL(tab?.url || '');
		if (protocol == 'https:' || protocol == 'http:') return { origin, tab: tab.id, icon: tab.favIconUrl };
	} catch { /* not a page */ }
	return { origin: '' };
};

let inTab = true;
api.tabs.getCurrent().then(tab => { inTab = !!tab; }, () => undefined);

const MENU = [['you', 'person', 'tab.you'], ['keys', 'keys', 'you.manage'], ['settings', 'settings', 'settings']] as const;

/** The picture of the person, and under it what is theirs. */
const Me = ({ name, active, page, go }: { name: string; active: KeyInfo; page: Page; go: (page: Page) => void }) => {
	const { open, setOpen, close, box } = useDrop('.menu button');
	return <div class="own" ref={box}>
		<button type="button" class="btn plain me" aria-label={t('menu')} title={active.name} aria-expanded={open} aria-current={page != 'site' && page != 'sites' ? 'true' : undefined} onClick={() => setOpen(!open)}><Avatar name={name} picture={active.picture} color={active.color} small /></button>
		{open && <ul class="menu">{MENU.map(([id, icon, label]) => <li key={id}><button type="button" aria-current={page == id ? 'page' : undefined} onClick={() => { close(); go(id); }}><Icon name={icon} />{t(label)}</button></li>)}</ul>}
	</div>;
};

/** Browsers put a new extension behind the puzzle icon, where its number is not seen. */
const Pin = () => {
	const [hidden, setHidden] = useState(false);
	useEffect(() => { api.action.getUserSettings?.().then(({ isOnToolbar }) => setHidden(isOnToolbar === false), () => undefined); }, []);
	return hidden ? <p class="hint">{t('pin')}</p> : null;
};

const App = () => {
	const [state, setState] = useState<AppState | null>(null);
	const [front, setFront] = useState<Front>({ origin: '' });
	const [page, setPage] = useState<Page>('site');
	const [other, setOther] = useState('');
	const [forgot, setForgot] = useState(false);
	const reload = async (): Promise<void> => {
		const next = await call<AppState>('state');
		document.documentElement.lang = setLanguage(next.settings.language);
		setState(next);
	};
	const busy = !state?.keys.length || state.locked || !['site', 'sites', 'you'].includes(page);
	useEffect(() => {
		const asked = (message: { event?: string }, _: unknown, reply: (value: boolean) => void): void => {
			if (message.event != 'ask' || busy) return;
			// In a tab this is only a page.
			reply(!inTab);
			if (!inTab) location.replace('prompt.html?popup');
		};
		api.runtime.onMessage.addListener(asked);
		return () => api.runtime.onMessage.removeListener(asked);
	}, [busy]);
	useEffect(() => {
		frontSite().then(async found => { setFront(found); if (!found.origin) setPage('you'); await reload(); });
		api.runtime.onMessage.addListener((message: { event?: string }) => { if (message.event == 'locked' || message.event == 'faces') reload(); });
	}, []);

	if (!state) return <Top title="nostrcheck keys" />;
	if (!state.keys.length) return <><Top title="nostrcheck keys" /><main class="body"><KeyForm first onDone={reload} /><Pin /></main></>;
	if (state.locked) return <>
		<Top title="nostrcheck keys"><span>{t('locked')}</span></Top>
		{forgot ? <main class="body"><Forgot keys={state.keys} onDone={async () => { setForgot(false); setPage('you'); await reload(); }} onCancel={() => setForgot(false)} /></main> : <main class="body">
			<Unlock keys={state.keys.length} onOpen={reload} />
			<p class="hint">{t('locked.again', { n: state.settings.lockMinutes })}</p>
			<button type="button" class="btn sm start" onClick={() => setForgot(true)}>{t('forgot')}</button>
		</main>}
	</>;

	const active = state.keys.find(k => k.pubkey == state.active) || state.keys[0];
	const go = (next: Page): void => { setOther(''); setPage(next); };
	const you = (): void => go('you');
	const tab = page == 'site' || page == 'sites' ? page : 'you';
	return <>
		<Top title="nostrcheck keys">
			<button type="button" class="btn plain" aria-label={t('lock')} title={t('lock')} onClick={async () => { await call('lock'); await reload(); }}><Icon name="lock" /></button>
			<Me name={state.seen?.identity.name || active.name} active={active} page={page} go={go} />
		</Top>
		<div class="page" id="panel" key={`${page} ${other} ${active.pubkey} ${state.settings.language}`}>
			{page == 'site' && (front.origin ? <SitePage origin={front.origin} tab={front.tab} icon={front.icon} state={state} /> : <NoSite />)}
			{page == 'sites' && (other ? <SitePage origin={other} tab={other == front.origin ? front.tab : undefined} state={state} back={() => setOther('')} /> : <SitesTab state={state} open={setOther} />)}
			{tab == 'you' && <main class="body">
				{page == 'you' && <YouTab state={state} active={active} reload={reload} go={go} />}
				{(page == 'keys' || page == 'save') && <KeysTab state={state} reload={reload} saving={page == 'save'} add={() => go('add')} back={you} />}
				{(page == 'relays' || page == 'servers') && <ListsTab first={page} back={you} />}
				{page == 'settings' && <SettingsPage settings={state.settings} reload={reload} back={you} />}
				{page == 'add' && <KeyForm back={() => go('keys')} onDone={async () => { await reload(); go('keys'); }} />}
			</main>}
		</div>
		<nav class="tabs" aria-label={t('sections')}>
			{TABS.map(([id, label]) => <button type="button" key={id} aria-current={tab == id ? 'page' : undefined} onClick={() => go(id)}>{t(label)}</button>)}
		</nav>
	</>;
};

sameVersion();
fitPopup();
render(<App />, document.getElementById('app')!);
