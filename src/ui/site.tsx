/** One site and what it can do, what was signed there, and the list of all of them. */
import { useEffect, useState } from 'preact/hooks';
import { hasText, locale, t } from '../shared/i18n';
import { DAYS, nounOf, summary, titleOf } from '../shared/log';
import type { AppState, Grant, LogEntry, SignedEntry, Silent, SiteRow, SiteView } from '../shared/types';
import { Avatar, Back, Band, Field, Icon, Problem, SiteMark, api, call, hostOf, useTask } from './parts';

const canOf = (what: string): string => {
	if (what == 'key' || what == 'encrypt' || what == 'decrypt' || what == 'all') return t(`can.${what}`);
	const kind = what.slice(5), key = `can.${kind}`;
	return hasText(key) ? t(key) : t('can.sign', { kind });
};

/** In the list: the one thing it does without asking, how many, or that it has done nothing yet. */
const doesOf = ({ free, sees, last, paused }: SiteRow): string => paused ? t('sites.paused') : free.length == 1 ? free[0] == 'all' ? t('sites.usual') : canOf(free[0]) : free.length ? t('sites.free', { n: free.length }) : t(sees ? 'sites.sees' : last ? 'sites.asks' : 'sites.unused');

/** "Note, 3 times", or only the reason when the request was not valid. */
const silentOf = ({ what, kind, times }: Silent): string => { const name = what ? nounOf({ what, kind } as LogEntry) : t('silent.what'); return times > 1 ? t('log.times', { what: name, n: times }) : name; };

const dayOf = (date: Date): string => date.toDateString();
const untilOf = (seconds: number): string => {
	const date = new Date(seconds * 1000);
	return dayOf(date) == dayOf(new Date()) ? t('until.today', { time: date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' }) }) : t('until.day', { day: date.toLocaleDateString(locale(), { day: 'numeric', month: 'long' }) });
};

const HOW = { asked: ['', 'log.asked'], free: ['warn', 'log.free'], no: ['bad', 'log.no'] } as const;

const Signed = ({ view, state, icon, back }: { view: SiteView; state: AppState; icon?: string; back: () => void }) => {
	const days = new Map<string, SignedEntry[]>();
	for (const entry of view.signed) { const day = dayOf(new Date(entry.at * 1000)); days.set(day, [...days.get(day) || [], entry]); }
	const key = state.keys.find(k => k.pubkey == view.pubkey);
	const today = dayOf(new Date()), yesterday = dayOf(new Date(Date.now() - 86400000));
	const dayName = (day: string): string => day == today ? t('log.today') : day == yesterday ? t('log.yesterday') : new Date(day).toLocaleDateString(locale(), { day: 'numeric', month: 'long' });
	return <>
		<Back to={hostOf(view.origin)} back={back} />
		<div class={`band c${key?.color || 0}`}><SiteMark origin={view.origin} icon={icon} /><div class="tight"><h1>{t('log.title')}</h1><p>{t('log.as', { host: hostOf(view.origin), name: key?.name || '' })}</p></div></div>
		<main class="body">
			{!view.signed.length && <p>{t('log.none')}</p>}
			{[...days].map(([day, entries]) => <section key={day}><h2 class="small">{dayName(day)}</h2><ul>{entries.map((entry, i) => {
				const by = state.keys.find(k => k.pubkey == entry.pubkey);
				const date = new Date(entry.at * 1000);
				return <li class="row entry-log" key={i}>
					<time dateTime={date.toISOString()}>{date.toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</time>
					<Avatar name={by?.name || ''} picture={by?.picture} color={by?.color} small />
					<span class="grow"><span dir="auto">{titleOf(entry)}</span><span class="says"><span class="hint">{by?.name}</span><span class={`how ${HOW[entry.how][0]}`}>{t(HOW[entry.how][1])}</span></span></span>
				</li>;
			})}</ul></section>)}
			<p class="hint">{t('log.hint', { n: DAYS })}</p>
		</main>
	</>;
};

const Choose = ({ view, state, onPick, back }: { view: SiteView; state: AppState; onPick: (pubkey: string) => void; back: () => void }) => <main class="body">
	<div class="tight"><h1>{t('site.choose')}</h1><p class="mono">{hostOf(view.origin)}</p></div>
	<ul>{state.keys.filter(key => !key.damaged).map(key => <li key={key.pubkey}><button type="button" class="row" aria-pressed={key.pubkey == view.pubkey} onClick={() => onPick(key.pubkey)}><Avatar name={key.name} picture={key.picture} color={key.color} small /><span class="grow">{key.name}</span></button></li>)}</ul>
	<p class="hint">{t('site.choose.hint')}</p>
	<button type="button" class="btn" onClick={back}>{t('cancel')}</button>
</main>;

/** `tab` is the page in front, when it is of this site. */
const SitePage = ({ origin, state, tab, icon, back }: { origin: string; state: AppState; tab?: number; icon?: string; back?: () => void }) => {
	const [view, setView] = useState<SiteView | null>(null);
	const [page, setPage] = useState<'' | 'choose' | 'signed'>('');
	const [changed, setChanged] = useState(false);
	const { error, run, busy } = useTask();
	const load = async (): Promise<void> => { setView(await call<SiteView>('site', { origin })); };
	useEffect(() => { run(load); }, [origin]);
	if (!view) return <main class="body"><Problem text={error} /></main>;
	if (page == 'signed') return <Signed view={view} state={state} icon={icon} back={() => setPage('')} />;
	if (page == 'choose') return <Choose view={view} state={state} back={() => setPage('')} onPick={pubkey => run(async () => {
		setPage('');
		if (pubkey == view.pubkey) return;
		await call('site.key', { origin, pubkey });
		setChanged(view.knows);
		await load();
	})} />;

	const key = state.keys.find(k => k.pubkey == view.pubkey) || state.keys[0];
	const grants = [...view.grants].sort((a, b) => Number(b.pubkey == view.pubkey) - Number(a.pubkey == view.pubkey) || a.what.localeCompare(b.what));
	const today = view.signed.filter(entry => dayOf(new Date(entry.at * 1000)) == dayOf(new Date()));
	const stop = (grant: Grant): Promise<void> => run(async () => { await call('sites.revoke', { origin, pubkey: grant.pubkey, what: grant.what }); await load(); });
	const isWeb = origin.startsWith('https:') || /^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(origin);
	return <>
		{back && <Back to={t('tab.sites')} back={back} />}
		<Band title color={key.color} name={key.name} picture={key.picture} origin={origin} icon={icon} says={view.knows ? 'site.knows' : 'site.would'}>
			{state.keys.length > 1 && <button type="button" class="on-key" aria-label={t('site.change')} onClick={() => setPage('choose')}>{t('site.change.short')}</button>}
		</Band>
		<main class="body">
			<Problem text={error} />
			{view.paused && <div class="note" role="status"><p>{t('site.paused')}</p><button type="button" class="btn sm" disabled={busy} onClick={() => run(async () => { await call('site.wake', { origin }); await load(); })}>{t('site.paused.do')}</button></div>}
			{changed && tab != undefined && <div class="note" role="status"><p>{t('site.reload')}</p><button type="button" class="btn sm" onClick={() => { api.tabs.reload(tab); setChanged(false); }}>{t('site.reload.do')}</button></div>}
			<section>
				<h2 class="small">{t('site.can')}</h2>
				<ul>
					{grants.map(grant => <li class="row" key={`${grant.pubkey} ${grant.what}`}>
						<div class="grow"><span>{canOf(grant.what)}</span><span class="hint">{grant.pubkey == view.pubkey ? untilOf(grant.expires) : t('site.with', { name: state.keys.find(k => k.pubkey == grant.pubkey)?.name || '', until: untilOf(grant.expires) })}</span></div>
						<button type="button" class="btn sm" disabled={busy} aria-label={t('site.stop', { what: canOf(grant.what) })} onClick={() => stop(grant)}>{t('stop')}</button>
					</li>)}
					<li class="row"><div class="grow"><span>{t(grants.some(grant => grant.what == 'all' && grant.pubkey == view.pubkey) ? 'site.grave' : grants.length ? 'site.else' : 'site.all')}</span><span class="hint">{t(isWeb ? 'site.ask-all' : 'site.insecure')}</span></div></li>
				</ul>
			</section>
			{(state.settings.history || view.signed.length > 0) && <div class="row lined"><div class="grow"><span>{t('site.today')}</span><span class="hint">{summary(today) || t('site.today.none')}</span></div>{view.signed.length > 0 && <button type="button" class="btn sm" onClick={() => setPage('signed')}>{t('site.see')}</button>}</div>}
			{view.silent.length > 0 && <section>
				<h2 class="small">{t('silent.title')}</h2>
				<ul>{view.silent.map(entry => <li class="row" key={`${entry.why} ${entry.what} ${entry.kind}`}>
					<div class="grow"><span>{silentOf(entry)}</span><span class="hint">{t(`silent.${entry.why}`)}</span></div>
					<time class="hint" dateTime={new Date(entry.at * 1000).toISOString()}>{new Date(entry.at * 1000).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit' })}</time>
				</li>)}</ul>
				<p class="hint">{t('silent.hint')}</p>
			</section>}
			{(view.grants.length > 0 || view.chosen || view.signed.length > 0 || view.silent.length > 0) && <div class="row lined"><span class="grow hint">{t('site.forget.hint')}</span><button type="button" class="btn sm risky" disabled={busy} onClick={() => run(async () => { await call('site.forget', { origin }); if (back) back(); else await load(); })}>{t('site.forget')}</button></div>}
		</main>
	</>;
};

const NoSite = () => <main class="body center"><div class="tight"><h1>{t('site.none')}</h1><p class="hint">{t('site.none.hint')}</p></div></main>;

const SitesTab = ({ state, open }: { state: AppState; open: (origin: string) => void }) => {
	const [rows, setRows] = useState<SiteRow[] | null>(null);
	const [text, setText] = useState('');
	const shown = rows?.filter(row => hostOf(row.origin).toLowerCase().includes(text.trim().toLowerCase()));
	const { error, run } = useTask();
	useEffect(() => { run(async () => { setRows(await call<SiteRow[]>('sites')); }); }, []);
	return <main class="body">
		<div class="tight"><h1>{t('sites.title')}</h1><p class="hint">{t('sites.hint')}</p></div>
		<Problem text={error} />
		{rows && !rows.length && <p>{t('sites.none')}</p>}
		{rows && rows.length > 1 && <Field label={t('sites.search')} value={text} onInput={setText} bare />}
		{rows && rows.length > 0 && !shown?.length && <p role="status">{t('sites.no-match')}</p>}
		<ul>{shown?.map(row => {
			const key = state.keys.find(k => k.pubkey == row.pubkey);
			return <li key={row.origin}><button type="button" class="row" onClick={() => open(row.origin)}>
				<SiteMark origin={row.origin} small />
				<span class="grow"><span>{hostOf(row.origin)}</span><span class="hint">{doesOf(row)}</span></span>
				<Avatar name={key?.name || ''} picture={key?.picture} color={key?.color} small />
				<Icon name="next" />
			</button></li>;
		})}</ul>
	</main>;
};

export { NoSite, SitePage, SitesTab };
