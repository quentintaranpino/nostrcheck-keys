/** Pieces shared by the popup and the signing window. Preact writes all outside text as text, never as HTML. */
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { isSame } from '../shared/diff';
import { lower, number, pieces, t, type Key } from '../shared/i18n';
import { plain } from '../shared/text';
import type { Diff, Heard } from '../shared/types';

const api: typeof chrome = (globalThis as unknown as { browser?: typeof chrome }).browser ?? globalThis.chrome;

const call = async <T = null>(what: string, input: Record<string, unknown> = {}): Promise<T> => {
	const answer = await api.runtime.sendMessage({ ...input, do: what }) as { data?: T; error?: string } | undefined;
	if (!answer) throw new Error(t('error.silent'));
	if (answer.error) throw new Error(answer.error);
	return answer.data as T;
};

/** Runs something that can take a moment, and keeps what went wrong. */
const useTask = (): { busy: boolean; error: string; run: (task: () => Promise<unknown>) => Promise<void>; clear: () => void } => {
	const [busy, setBusy] = useState(false);
	const [error, setError] = useState('');
	return {
		busy, error, clear: () => setError(''),
		run: async task => {
			setBusy(true);
			setError('');
			try { await task(); } catch (problem) { setError(problem instanceof Error ? problem.message : t('error')); } finally { setBusy(false); }
		},
	};
};

const Problem = ({ text }: { text: string }) => <div role="alert">{text && <div class="note danger"><p>{text}</p></div>}</div>;

const Top = ({ title, children }: { title: string; children?: ComponentChildren }) => <header class="top"><span class="mark" aria-hidden="true" /><b>{title}</b><div class="who">{children}</div></header>;

const ICONS = {
	lock: <path d="M6 11V8a6 6 0 0 1 12 0v3M4.5 11h15v9.5h-15z" />,
	settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2" /><circle cx="9" cy="17" r="2" /></>,
	keys: <><circle cx="8" cy="15.5" r="4" /><path d="M11 12.5l8-8M16 7.5l3 3" /></>,
	person: <><circle cx="12" cy="8" r="3.5" /><path d="M5 20c0-4 3-6 7-6s7 2 7 6" /></>,
	next: <path d="M9 5l7 7-7 7" />,
	back: <path d="M15 5l-7 7 7 7" />,
	pencil: <path d="M4.5 19.5h3.5L19.5 8 16 4.5 4.5 16zM13.5 7l3.5 3.5" />,
	more: <path d="M5 12h.01M12 12h.01M19 12h.01" stroke-width="2.6" />,
	eye: <><path d="M2.5 12c2.5-4.3 5.7-6.5 9.5-6.5s7 2.2 9.5 6.5c-2.5 4.3-5.7 6.5-9.5 6.5S5 16.3 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></>,
	save: <path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M4.5 19.5h15" />,
	close: <path d="M6 6l12 12M18 6L6 18" />,
	plus: <path d="M12 5v14M5 12h14" />,
	check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
	dropper: <path d="M11 6.5l6.5 6.5M13 8.5L4.5 17v2.5H7l8.5-8.5M14 9.5l3-3a1.8 1.8 0 0 1 2.5 2.5l-3 3" />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square">{ICONS[name]}</svg>;

/** A text with something else than text in it. */
const Rich = ({ k, ...values }: { k: Key } & Record<string, ComponentChildren>) => <>{pieces(k).map((piece, i) => i % 2 ? values[piece] : piece)}</>;

/**
 * The browser gives a popup less height when its own window is low, and then the answers
 * would be under the edge. Once its size settles, the page takes what there is.
 */
const fitPopup = (): void => {
	// On a phone it has the whole screen.
	if (!api.windows) { document.body.classList.add('phone'); return; }
	const app = document.getElementById('app')!;
	let timer = 0;
	const fit = (): void => {
		if (document.documentElement.scrollHeight <= innerHeight + 1) return;
		app.style.minHeight = '0';
		app.style.height = `${innerHeight}px`;
	};
	const later = (): void => { clearTimeout(timer); timer = window.setTimeout(fit, 120); };
	addEventListener('resize', later);
	later();
};

declare const VERSION: string;

/** The files were replaced and the background is still the one from before. Both have to be the same. */
const sameVersion = (): void => { if (VERSION != api.runtime.getManifest().version) api.runtime.reload(); };

const hostOf = (origin: string): string => origin.replace(/^https:\/\//, '');

/** The icon the browser already has. Asking the site for it would tell it. */
const iconOf = (origin: string): string => {
	if (!api.runtime.getManifest().permissions?.includes('favicon' as chrome.runtime.ManifestPermission)) return '';
	return `${api.runtime.getURL('_favicon/')}?pageUrl=${encodeURIComponent(`${origin}/`)}&size=64`;
};

/** The icon of a site, or its letter. `icon` is the one of the tab, for browsers that don't give the others. */
const SiteMark = ({ origin, icon, small }: { origin: string; icon?: string; small?: boolean }) => {
	const [failed, setFailed] = useState('');
	const src = iconOf(origin) || (icon?.startsWith('data:image/') ? icon : '');
	let letter = '?';
	try { letter = new URL(origin).hostname.replace(/^www\./, '')[0] || '?'; } catch { /* no letter */ }
	return <span class={small ? 'mk sm' : 'mk'} aria-hidden="true">{src && src != failed ? <img src={src} alt="" onError={() => setFailed(src)} /> : letter}</span>;
};

/** Two floors over the color of the key: the site, and under it the key it gets. */
const Band = ({ color, grave, name, picture, origin, icon, title, says, hint, children }: { color: number; grave?: boolean; name: string; picture?: string; origin: string; icon?: string; title?: boolean; says: Key; hint?: string; children?: ComponentChildren }) => <div class={`band floors ${grave ? 'grave' : `c${color || 0}`}`}>
	<div class="floor">
		<SiteMark origin={origin} icon={icon} small />
		{title ? <h1 class="site">{hostOf(origin)}</h1> : <span class="site host">{hostOf(origin)}</span>}
	</div>
	<div class="floor deep">
		<Avatar name={name} picture={picture} color={color} small />
		<p class="as" title={hint}><Rich k={says} name={<b>{name}</b>} /></p>
		{children}
	</div>
</div>;

/** The way back over a page that has no title of its own: an arrow and where it goes. */
const Back = ({ to, back }: { to: string; back: () => void }) => <button type="button" class="crumb" onClick={back}><Icon name="back" />{to}</button>;

/** The picture, or the first letter while there is none or if it doesn't load. */
const Avatar = ({ name, picture, small, color }: { name: string; picture?: string; small?: boolean; color?: number }) => {
	const [failed, setFailed] = useState('');
	const [ready, setReady] = useState('');
	const shown = !!picture && picture != failed;
	const waiting = shown && ready != picture && !picture.startsWith('data:');
	return <span class={`av${small ? ' sm' : ''}${color == undefined ? '' : ` c${color}`}${waiting ? ' sk' : ''}`} aria-hidden="true">
		{shown ? <img src={picture} alt="" onLoad={() => setReady(picture)} referrerpolicy="no-referrer" onError={() => setFailed(picture)} /> : [...name.trim()][0]?.toUpperCase() || '?'}
	</span>;
};

/** Something that opens under a button, and closes with Escape or anywhere else. `first` is what gets the focus. */
const useDrop = (first: string) => {
	const [open, setOpen] = useState(false);
	const box = useRef<HTMLDivElement>(null);
	const close = (): void => { setOpen(false); box.current?.querySelector('button')?.focus(); };
	useEffect(() => {
		if (!open) return;
		box.current?.querySelector<HTMLElement>(first)?.focus();
		const outside = (event: Event): void => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
		// In the popup, Escape would close all of it.
		const keys = (event: KeyboardEvent): void => {
			if (event.key == 'Escape') { event.preventDefault(); close(); }
			const step = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
			const all = [...box.current?.querySelectorAll<HTMLElement>('button + * button') || []];
			const at = all.indexOf(document.activeElement as HTMLElement);
			if (!step || at < 0) return;
			event.preventDefault();
			all[(at + step + all.length) % all.length].focus();
		};
		addEventListener('pointerdown', outside);
		addEventListener('focusin', outside);
		addEventListener('keydown', keys);
		return () => { removeEventListener('pointerdown', outside); removeEventListener('focusin', outside); removeEventListener('keydown', keys); };
	}, [open]);
	return { open, setOpen, close, box };
};

/** The banner of the profile over the color of the key, which stays when there is none. */
const Banner = ({ picture, color }: { picture: string; color: number }) => {
	const [failed, setFailed] = useState('');
	return <div class={`banner c${color}`} aria-hidden="true">{picture && picture != failed && <img src={picture} alt="" referrerpolicy="no-referrer" onError={() => setFailed(picture)} />}</div>;
};

interface FieldProps { label: string; value: string; onInput: (value: string) => void; secret?: boolean; fresh?: boolean; mono?: boolean; focus?: boolean; placeholder?: string; bare?: boolean; hint?: string; action?: ComponentChildren }

const Field = ({ label, value, onInput, secret, fresh, mono, focus, placeholder, bare, hint, action }: FieldProps) => {
	const id = useId();
	const [shown, setShown] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => { if (focus) input.current?.focus(); }, []);
	return <div class="field">
		{!bare && <label for={id}>{label}</label>}
		<div class="input">
			<input ref={input} aria-label={bare ? label : undefined} id={id} class={mono ? 'mono' : undefined} type={(secret && !shown ? 'password' : 'text') as 'text'} value={value} placeholder={bare ? label : placeholder} spellcheck={false} autocapitalize="off" autocomplete={secret ? (fresh ? 'new-password' : 'current-password') : 'off'} aria-describedby={hint ? `${id}-hint` : undefined} onInput={event => onInput(event.currentTarget.value)} />
			{secret && <button type="button" class="btn sm" aria-pressed={shown} aria-label={t('show-field', { field: lower(label) })} onClick={() => setShown(!shown)}>{shown ? t('hide') : t('show')}</button>}
			{action}
		</div>
		{hint && <p class="hint" id={`${id}-hint`}>{hint}</p>}
	</div>;
};

const Unlock = ({ keys, onOpen }: { keys?: number; onOpen: () => void }) => {
	const [password, setPassword] = useState('');
	const { busy, error, run } = useTask();
	const submit = (event: Event): void => {
		event.preventDefault();
		run(async () => { await call('unlock', { password }); setPassword(''); onOpen(); });
	};
	return <>
		{keys != undefined && <div class="tight"><h1>{t('locked.title')}</h1><p class="hint">{t('locked.keys', { n: keys })}</p></div>}
		<form class="stack" onSubmit={submit}>
			<Field label={t('password')} value={password} onInput={setPassword} secret focus />
			<Problem text={error} />
			<button class="btn primary" disabled={busy || !password}>{busy ? t('unlocking') : t('unlock')}</button>
		</form>
	</>;
};

const SIGNS = { '+': ['add', 'diff.added'], '-': ['del', 'diff.removed'], '~': ['mod', 'diff.changed'] } as const;

const Changes = ({ diff }: { diff: Diff }) => <ul class="diff">
	{diff.kept > 0 && <li><span class="sign" aria-hidden="true">=</span><span>{t('diff.keeps', { n: diff.kept })}</span></li>}
	{diff.items.map((item, i) => <li key={i} class={SIGNS[item.sign][0]}><span class="sign" aria-label={t(SIGNS[item.sign][1])} role="img">{item.sign == '-' ? '−' : item.sign}</span><span class="mono">{plain(item.label)}{item.detail && ` · ${plain(item.detail)}`}</span></li>)}
	{diff.more > 0 && <li><span class="sign" aria-hidden="true">…</span><span>{t('diff.more', { n: diff.more })}</span></li>}
	{diff.hidden == 'added' && <li class="add"><span class="sign" aria-hidden="true">+</span><span>{diff.part}</span></li>}
	{diff.hidden == 'changed' && <li class="mod"><span class="sign" aria-hidden="true">~</span><span>{t('diff.part-changes', { part: diff.part })}</span></li>}
	{diff.hidden == 'removed' && <li class="del"><span class="sign" aria-hidden="true">−</span><span>{diff.part}</span></li>}
	{isSame(diff) && (diff.same ? <li><span class="sign" aria-hidden="true">=</span><span>{t('diff.nothing')}</span></li> : <li class="mod"><span class="sign" aria-hidden="true">~</span><span>{t('diff.only-form')}</span></li>)}
</ul>;

/** Said when a newer copy could be where nobody answered. */
const Doubt = ({ heard }: { heard: Heard }) => heard.weak ? <div class="note danger"><p>{!heard.ownAsked ? t('diff.some', { n: heard.answered, all: heard.asked }) : heard.ownAnswered ? t('diff.some-of-yours', { n: heard.ownAnswered, all: heard.ownAsked }) : t('diff.none-of-yours', { n: heard.ownAsked })}</p></div> : null;

/** Long text, whole if the person asks for it. What is not shown yet is said with its size. */
const Long = ({ text, step, code }: { text: string; step: number; code?: boolean }) => {
	const [max, setMax] = useState(step);
	const left = text.length - max;
	const shown = left > 0 ? text.slice(0, max) : text;
	return <>
		{code ? <pre class="quote" tabIndex={0}>{shown}</pre> : <div class="quote" dir="auto">{shown}</div>}
		{left > 0 && <div class="note"><p>{t('chars-left', { n: left })}</p><button type="button" class="btn sm" onClick={() => setMax(max + Math.max(step, 100000))}>{t('show-more')}</button></div>}
	</>;
};

/** Back to where the person came from, with the name of the page. */
const Title = ({ text, back, children }: { text: string; back: () => void; children?: ComponentChildren }) => <div class="title"><button type="button" class="btn plain" aria-label={t('back')} onClick={back}><Icon name="back" /></button><div class="tight"><h1>{text}</h1>{children}</div></div>;

export { sameVersion, Avatar, Back, Band, Banner, Changes, Doubt, Field, Icon, fitPopup, Long, Problem, Rich, SiteMark, Title, Top, Unlock, hostOf, number, api, call, useDrop, useTask };
