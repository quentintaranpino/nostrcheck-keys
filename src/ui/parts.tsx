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
	next: <path d="M9 5l7 7-7 7" />,
	back: <path d="M15 5l-7 7 7 7" />,
};
const Icon = ({ name }: { name: keyof typeof ICONS }) => <svg class="icon" aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="square">{ICONS[name]}</svg>;

/** A text with something else than text in it. */
const Rich = ({ k, ...values }: { k: Key } & Record<string, ComponentChildren>) => <>{pieces(k).map((piece, i) => i % 2 ? values[piece] : piece)}</>;

/**
 * The browser gives a popup less height when its own window is low, and then the answers
 * would be under the edge. Once its size settles, the page takes what there is.
 */
const fitPopup = (): void => {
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

const hostOf = (origin: string): string => origin.replace(/^https:\/\//, '');

/** The letter of a site. Asking for its icon would tell someone which sites are used. */
const SiteMark = ({ origin, small }: { origin: string; small?: boolean }) => {
	let letter = '?';
	try { letter = new URL(origin).hostname.replace(/^www\./, '')[0] || '?'; } catch { /* no letter */ }
	return <span class={small ? 'mk sm' : 'mk'} aria-hidden="true">{letter}</span>;
};

/** A key and a site, one in front of the other, over the color of the key. */
const Band = ({ color, grave, name, picture, origin, small, children }: { color: number; grave?: boolean; name: string; picture?: string; origin: string; small?: boolean; children: ComponentChildren }) => <div class={`band ${grave ? 'grave' : `c${color}`}${small ? ' low' : ''}`}>
	<div class="pair" aria-hidden="true"><Avatar name={name} picture={picture} color={color} /><span class="way" /><SiteMark origin={origin} /></div>
	{children}
</div>;

/** The picture, or the first letter while there is none or if it doesn't load. */
const Avatar = ({ name, picture, small, color }: { name: string; picture?: string; small?: boolean; color?: number }) => {
	const [failed, setFailed] = useState('');
	return <span class={`av${small ? ' sm' : ''}${color == undefined ? '' : ` c${color}`}`} aria-hidden="true">
		{picture && picture != failed ? <img src={picture} alt="" referrerpolicy="no-referrer" onError={() => setFailed(picture)} /> : [...name.trim()][0]?.toUpperCase() || '?'}
	</span>;
};

interface FieldProps { label: string; value: string; onInput: (value: string) => void; secret?: boolean; fresh?: boolean; mono?: boolean; focus?: boolean; placeholder?: string; hint?: string; action?: ComponentChildren }

const Field = ({ label, value, onInput, secret, fresh, mono, focus, placeholder, hint, action }: FieldProps) => {
	const id = useId();
	const [shown, setShown] = useState(false);
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => { if (focus) input.current?.focus(); }, []);
	return <div class="field">
		<label for={id}>{label}</label>
		<div class="input">
			<input ref={input} id={id} class={mono ? 'mono' : undefined} type={(secret && !shown ? 'password' : 'text') as 'text'} value={value} placeholder={placeholder} spellcheck={false} autocapitalize="off" autocomplete={secret ? (fresh ? 'new-password' : 'current-password') : 'off'} aria-describedby={hint ? `${id}-hint` : undefined} onInput={event => onInput(event.currentTarget.value)} />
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

export { Avatar, Band, Changes, Doubt, Field, Icon, fitPopup, Long, Problem, Rich, SiteMark, Title, Top, Unlock, hostOf, number, api, call, useTask };
