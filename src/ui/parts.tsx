/** Pieces shared by the popup and the signing window. Preact writes all outside text as text, never as HTML. */
import type { ComponentChildren } from 'preact';
import { useEffect, useId, useRef, useState } from 'preact/hooks';
import { plain } from '../shared/text';
import type { Diff } from '../shared/types';

const api: typeof chrome = (globalThis as unknown as { browser?: typeof chrome }).browser ?? globalThis.chrome;

const call = async <T = null>(what: string, input: Record<string, unknown> = {}): Promise<T> => {
	const answer = await api.runtime.sendMessage({ ...input, do: what }) as { data?: T; error?: string } | undefined;
	if (!answer) throw new Error('The extension did not answer. Try again.');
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
			try { await task(); } catch (problem) { setError(problem instanceof Error ? problem.message : 'Something went wrong.'); } finally { setBusy(false); }
		},
	};
};

const Problem = ({ text }: { text: string }) => <div role="alert">{text && <div class="note danger"><p>{text}</p></div>}</div>;

const Top = ({ title, children }: { title: string; children?: ComponentChildren }) => <header class="top"><span class="mark" aria-hidden="true" /><b>{title}</b><div class="who">{children}</div></header>;

/** The picture, or the first letter while there is none or if it doesn't load. */
const Avatar = ({ name, picture, small }: { name: string; picture?: string; small?: boolean }) => {
	const [failed, setFailed] = useState('');
	return <span class={small ? 'av sm' : 'av'} aria-hidden="true">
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
			{secret && <button type="button" class="btn sm" aria-pressed={shown} aria-label={`Show ${label.toLowerCase()}`} onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>}
			{action}
		</div>
		{hint && <p class="hint" id={`${id}-hint`}>{hint}</p>}
	</div>;
};

const Unlock = ({ count, onOpen }: { count?: number; onOpen: () => void }) => {
	const [password, setPassword] = useState('');
	const { busy, error, run } = useTask();
	const submit = (event: Event): void => {
		event.preventDefault();
		run(async () => { await call('unlock', { password }); setPassword(''); onOpen(); });
	};
	return <>
		{count != undefined && <div class="tight"><h1>{count == 1 ? '1 key' : `${count} keys`} in this browser</h1><p class="hint">Encrypted on this device. No server has {count == 1 ? 'it' : 'them'}.</p></div>}
		<form class="stack" onSubmit={submit}>
			<Field label="Password" value={password} onInput={setPassword} secret focus />
			<Problem text={error} />
			<button class="btn primary" disabled={busy || !password}>{busy ? 'Unlocking…' : 'Unlock'}</button>
		</form>
	</>;
};

const SIGNS = { '+': ['add', 'Added'], '-': ['del', 'Removed'], '~': ['mod', 'Changed'] } as const;

const Changes = ({ diff }: { diff: Diff }) => <ul class="diff">
	{diff.kept > 0 && <li><span class="sign" aria-hidden="true">=</span><span>Keeps {diff.kept.toLocaleString('en')}</span></li>}
	{diff.items.map((item, i) => <li key={i} class={SIGNS[item.sign][0]}><span class="sign" aria-label={SIGNS[item.sign][1]} role="img">{item.sign == '-' ? '−' : item.sign}</span><span class="mono">{plain(item.label)}{item.detail && ` · ${plain(item.detail)}`}</span></li>)}
	{diff.more > 0 && <li><span class="sign" aria-hidden="true">…</span><span>And {diff.more.toLocaleString('en')} more</span></li>}
	{diff.hidden == 'changed' && <li class="mod"><span class="sign" aria-hidden="true">~</span><span>The private part of the list changes</span></li>}
	{diff.hidden == 'removed' && <li class="del"><span class="sign" aria-hidden="true">−</span><span>The private part of the list</span></li>}
	{!diff.added && !diff.removed && !diff.changed && !diff.hidden && !diff.items.length && <li><span class="sign" aria-hidden="true">=</span><span>Nothing changes</span></li>}
</ul>;

export { Avatar, Changes, Field, Problem, Top, Unlock, api, call, useTask };
