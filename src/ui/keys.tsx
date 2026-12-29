import { getPublicKey } from 'nostr-tools/pure';
import { decode } from 'nostr-tools/nip19';
import { hexToBytes } from 'nostr-tools/utils';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, type Key } from '../shared/i18n';
import { npub, shortNpub } from '../shared/text';
import type { AppState, KeyInfo } from '../shared/types';
import { Avatar, Field, Icon, Problem, Rich, Title, call, useTask } from './parts';

const MIN = 10;

/** The npub of a private key in hex. A public key in hex looks the same, so the person has to see which one comes out. */
const npubOfHex = (text: string): string => {
	if (!/^[0-9a-f]{64}$/i.test(text.trim())) return '';
	try { return shortNpub(getPublicKey(hexToBytes(text.trim().toLowerCase()))); } catch { return ''; }
};

const useCopy = (text: string): { said: string; copy: () => Promise<void> } => {
	const [said, setSaid] = useState('');
	const copy = async (): Promise<void> => {
		try { await navigator.clipboard.writeText(text); setSaid(t('copied')); } catch { setSaid(t('not-copied')); }
		setTimeout(() => setSaid(''), 2000);
	};
	return { said, copy };
};

const CopyButton = ({ text, label }: { text: string; label: string }) => {
	const { said, copy } = useCopy(text);
	return <button type="button" class="btn sm" aria-label={label} onClick={copy}><span aria-live="polite">{said || t('copy')}</span></button>;
};

/** The public key, copied by pressing on it. */
const PublicKey = ({ pubkey }: { pubkey: string }) => {
	const full = npub(pubkey);
	const { said, copy } = useCopy(full);
	return <button type="button" class="row pub" title={t('you.public-key.copy')} onClick={copy}>
		<span class="grow"><span class="hint">{t('you.public-key')}</span><span class="mono">{`${full.slice(0, 20)}…${full.slice(-10)}`}</span></span>
		<span class={said ? 'state ok' : 'hint'} aria-live="polite">{said || t('copy')}</span>
	</button>;
};

/** Whether a text can be a private key, so that a mistake is said before the password is asked. */
const isKey = (text: string): boolean => {
	const value = text.trim();
	if (value.startsWith('ncryptsec1') || npubOfHex(value)) return true;
	try { return decode(value).type == 'nsec'; } catch { return false; }
};

/** A new key or one that already exists, and then the password. The first one also sets it. */
const KeyForm = ({ first, onDone, back }: { first?: boolean; onDone: () => void; back?: () => void }) => {
	const [how, setHow] = useState<'create' | 'import'>('create');
	const [name, setName] = useState('');
	const [text, setText] = useState('');
	const [copyPassword, setCopyPassword] = useState('');
	const [password, setPassword] = useState('');
	const [again, setAgain] = useState('');
	const [step, setStep] = useState<'key' | 'password'>('key');
	const { busy, error, run, clear } = useTask();
	const isCopy = text.trim().startsWith('ncryptsec1');
	const fromHex = how == 'import' ? npubOfHex(text) : '';
	const submit = (event: Event): void => {
		event.preventDefault();
		run(async () => {
			if (step == 'key') {
				if (how == 'import' && !isKey(text)) throw new Error(t('error.not-a-key'));
				setStep('password');
				return;
			}
			if (first && password.length < MIN) throw new Error(t('error.short', { n: MIN }));
			if (first && password != again) throw new Error(t('error.not-same'));
			await (how == 'create' ? call('key.create', { name, password }) : call('key.import', { text, copyPassword, name, password }));
			onDone();
		});
	};
	if (step == 'password') return <form class="stack" key="password" onSubmit={submit}>
		<Title text={t(first ? 'keys.step.new' : 'keys.step.password')} back={() => { clear(); setStep('key'); }} />
		<p>{t(first ? 'keys.step.new.hint' : 'keys.step.password.hint')}</p>
		<Field label={t(first ? 'keys.new-password' : 'your-password')} value={password} onInput={setPassword} secret fresh={first} focus hint={first ? t('keys.new-password.hint', { n: MIN }) : undefined} />
		{first && <Field label={t('keys.repeat')} value={again} onInput={setAgain} secret fresh />}
		<Problem text={error} />
		<button class="btn primary" disabled={busy || !password}>{t(busy ? 'keys.encrypting' : how == 'create' ? 'keys.create' : 'keys.add-it')}</button>
	</form>;
	return <>
		{back ? <Title text={t('keys.add')} back={back} /> : <div class="tight"><h1>{t('keys.first')}</h1><p class="hint">{t('keys.first.hint')}</p></div>}
		<div class="seg">
			<button type="button" aria-pressed={how == 'create'} onClick={() => { setHow('create'); clear(); }}>{t('keys.new')}</button>
			<button type="button" aria-pressed={how == 'import'} onClick={() => { setHow('import'); clear(); }}>{t('keys.have')}</button>
		</div>
		<form class="stack" key="key" onSubmit={submit}>
			{how == 'import' && <Field label={t('keys.private')} value={text} onInput={setText} secret fresh mono hint={t('keys.private.hint')} />}
			{fromHex && <div class="note" role="status"><p><Rich k="keys.hex" npub={<span class="mono">{fromHex}</span>} /></p></div>}
			{how == 'import' && isCopy && <Field label={t('keys.copy-password')} value={copyPassword} onInput={setCopyPassword} secret />}
			<Field label={t('keys.name')} value={name} onInput={setName} placeholder={t('keys.name.placeholder')} />
			<Problem text={error} />
			<button class="btn primary" disabled={busy || how == 'import' && !text.trim()}>{t('keys.next')}</button>
		</form>
	</>;
};

/** The colors to choose from. White text can be read on all of them. */
const COLORS: Key[] = ['color.0', 'color.1', 'color.2', 'color.3', 'color.4', 'color.5', 'color.6', 'color.7'];

const ColorPicker = ({ item, reload }: { item: KeyInfo; reload: () => Promise<void> }) => {
	const [open, setOpen] = useState(false);
	const { error, run } = useTask();
	const box = useRef<HTMLDivElement>(null);
	const close = (): void => { setOpen(false); box.current?.querySelector('button')?.focus(); };
	const choose = (color: number): void => { close(); run(async () => { await call('key.color', { pubkey: item.pubkey, color }); await reload(); }); };
	useEffect(() => {
		if (!open) return;
		box.current?.querySelector<HTMLElement>('.colors [aria-pressed="true"]')?.focus();
		const outside = (event: Event): void => { if (!box.current?.contains(event.target as Node)) setOpen(false); };
		// In the popup, Escape would close all of it.
		const escape = (event: KeyboardEvent): void => { if (event.key == 'Escape') { event.preventDefault(); close(); } };
		addEventListener('pointerdown', outside);
		addEventListener('focusin', outside);
		addEventListener('keydown', escape);
		return () => { removeEventListener('pointerdown', outside); removeEventListener('focusin', outside); removeEventListener('keydown', escape); };
	}, [open]);
	const label = t('keys.color', { color: t(COLORS[item.color]) });
	return <div class="picker" ref={box}>
		<button type="button" class={`dropper c${item.color}`} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="dropper" /></button>
		{open && <div class="colors" role="group" aria-label={label}>{COLORS.map((name, color) => <button type="button" key={name} class={`c${color}`} title={t(name)} aria-label={t(name)} aria-pressed={item.color == color} onClick={() => choose(color)} />)}</div>}
		<Problem text={error} />
	</div>;
};

const fileOf = (pubkey: string): string => `nostr-key-${npub(pubkey).slice(0, 12)}.txt`;

const download = (file: string, text: string): void => {
	const link = document.createElement('a');
	// A data address goes on if the popup closes while the browser asks where to save it.
	link.href = `data:text/plain,${text}%0A`;
	link.download = file;
	link.click();
};

/** Without the password nobody opens the keys, so what is left is to take them out and begin again. */
const Forgot = ({ keys, onDone, onCancel }: { keys: KeyInfo[]; onDone: () => void; onCancel: () => void }) => {
	const [sure, setSure] = useState(false);
	const { busy, error, run } = useTask();
	return <div class="stack">
		<div class="tight"><h1>{t('forgot')}</h1><p class="hint">{t('forgot.hint')}</p></div>
		<ul>{keys.map(key => <li key={key.pubkey} class="row">
			<Avatar name={key.name} picture={key.picture} color={key.color} small />
			<span class="grow"><span>{key.name}</span><span class="mono">{shortNpub(key.pubkey)}</span></span>
			{key.damaged ? <span class="state bad">{t('keys.damaged')}</span> : <button type="button" class="btn sm" aria-label={t('forgot.save-of', { name: key.name })} onClick={() => run(async () => download(fileOf(key.pubkey), await call<string>('key.sealed', { pubkey: key.pubkey })))}>{t('forgot.save')}</button>}
		</li>)}</ul>
		<p class="hint">{t('forgot.copies')}</p>
		<div class="note danger"><p>{t('forgot.warning', { n: keys.length })}</p></div>
		<label class="choice"><input type="checkbox" checked={sure} onChange={event => setSure(event.currentTarget.checked)} /><span class="grow">{t('forgot.sure')}</span></label>
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn wide" onClick={onCancel}>{t('back')}</button><button type="button" class="btn risky wide" disabled={!sure || busy} onClick={() => run(async () => { await call('erase', { sure }); onDone(); })}>{t('forgot.erase')}</button></div>
	</div>;
};

const SaveCopy = ({ item, onDone, onCancel }: { item: KeyInfo; onDone: (text: string) => void; onCancel: () => void }) => {
	const [saved, setSaved] = useState(false);
	const [password, setPassword] = useState('');
	const [another, setAnother] = useState(false);
	const [filePassword, setFilePassword] = useState('');
	const [again, setAgain] = useState('');
	const { busy, error, run } = useTask();
	const file = fileOf(item.pubkey);
	// A password typed for the file is not kept when the other way is chosen.
	const choose = (other: boolean): void => { setAnother(other); setFilePassword(''); setAgain(''); };
	const submit = (event: Event): void => {
		event.preventDefault();
		run(async () => {
			if (another && filePassword != again) throw new Error(t('error.not-same-file'));
			const text = await call<string>('key.export', { pubkey: item.pubkey, password, filePassword: another ? filePassword : password });
			download(file, text);
			setSaved(true);
		});
	};
	// The browser doesn't tell whether the file was kept, so the person says it.
	if (saved) return <div class="stack">
		<div class="tight"><h1>{t('keys.kept')}</h1><p class="hint"><Rich k="keys.kept.hint" file={<span class="mono nowrap">{file}</span>} /></p></div>
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn wide" onClick={() => onDone(t('keys.kept.no.said'))}>{t('keys.kept.no')}</button><button type="button" class="btn primary wide" disabled={busy} onClick={() => run(async () => { await call('key.saved', { pubkey: item.pubkey }); onDone(t('keys.kept.yes.said', { file })); })}>{t('keys.kept.yes')}</button></div>
	</div>;
	return <form class="stack" onSubmit={submit}>
		<Title text={t('keys.saving', { name: item.name })} back={onCancel}><p class="hint">{t('keys.saving.hint')}</p></Title>
		<Field label={t('your-password')} value={password} onInput={setPassword} secret focus hint={t('unlock-with')} />
		<fieldset class="choices">
			<legend>{t('keys.protect')}</legend>
			<label class="choice"><input type="radio" name="file-password" checked={!another} onChange={() => choose(false)} /><span class="grow"><span>{t('keys.protect.same')}</span><span class="hint">{t('keys.protect.same.hint')}</span></span></label>
			<label class="choice"><input type="radio" name="file-password" checked={another} onChange={() => choose(true)} /><span class="grow"><span>{t('keys.protect.other')}</span><span class="hint">{t('keys.protect.other.hint')}</span></span></label>
		</fieldset>
		{another && <Field label={t('keys.file-password')} value={filePassword} onInput={setFilePassword} secret fresh hint={t('keys.file-password.hint', { n: MIN })} />}
		{another && <Field label={t('keys.file-repeat')} value={again} onInput={setAgain} secret fresh />}
		<p class="hint"><Rich k="keys.file" file={<span class="mono nowrap">{file}</span>} /></p>
		<div class="dock">
			<Problem text={error} />
			<div class="actions"><button type="button" class="btn" onClick={onCancel}>{t('cancel')}</button><button class="btn primary wide" disabled={busy || !password || another && !filePassword}>{t(busy ? 'keys.encrypting' : 'keys.file.do')}</button></div>
		</div>
	</form>;
};

const Reveal = ({ item, onDone }: { item: KeyInfo; onDone: () => void }) => {
	const [password, setPassword] = useState('');
	const [secret, setSecret] = useState('');
	const { busy, error, run } = useTask();
	useEffect(() => {
		if (!secret) return;
		const timer = setTimeout(onDone, 60000);
		return () => clearTimeout(timer);
	}, [secret]);
	if (secret) return <div class="stack">
		<div class="tight"><h1>{t('keys.shown', { name: item.name })}</h1><p class="hint">{t('keys.shown.hint')}</p></div>
		<div class="quote mono">{secret}</div>
		<div class="actions"><CopyButton text={secret} label={t('keys.shown.copy')} /><button type="button" class="btn sm" onClick={onDone}>{t('hide')}</button></div>
	</div>;
	return <form class="stack" onSubmit={event => { event.preventDefault(); run(async () => { setSecret(await call<string>('key.reveal', { pubkey: item.pubkey, password })); setPassword(''); }); }}>
		<div class="tight"><h1>{t('keys.showing', { name: item.name })}</h1><p class="hint">{t('keys.showing.hint')}</p></div>
		<Field label={t('your-password')} value={password} onInput={setPassword} secret focus />
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn" onClick={onDone}>{t('cancel')}</button><button class="btn primary wide" disabled={busy || !password}>{t(busy ? 'keys.checking' : 'keys.show.do')}</button></div>
	</form>;
};

const Remove = ({ item, onDone, onCancel }: { item: KeyInfo; onDone: () => void; onCancel: () => void }) => {
	const [sure, setSure] = useState(false);
	const { busy, error, run } = useTask();
	return <form class="stack" onSubmit={event => { event.preventDefault(); run(async () => { await call('key.remove', { pubkey: item.pubkey }); onDone(); }); }}>
		<div class="tight"><h1>{t('keys.removing', { name: item.name })}</h1><p class="mono">{shortNpub(item.pubkey)}</p></div>
		<div class="note danger"><p>{t(item.backedUp ? 'keys.remove.saved' : 'keys.remove.unsaved')}</p></div>
		<label class="check"><input type="checkbox" checked={sure} onChange={event => setSure(event.currentTarget.checked)} /><span>{t('keys.remove.sure')}</span></label>
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn wide" onClick={onCancel}>{t('keys.remove.keep')}</button><button class="btn risky wide" disabled={!sure || busy}>{t('keys.remove.do')}</button></div>
	</form>;
};

const Rename = ({ item, onDone, onCancel }: { item: KeyInfo; onDone: () => void; onCancel: () => void }) => {
	const [name, setName] = useState(item.name);
	const { busy, error, run } = useTask();
	return <form class="stack" onSubmit={event => { event.preventDefault(); run(async () => { await call('key.rename', { pubkey: item.pubkey, name }); onDone(); }); }}>
		<h1>{t('keys.renaming', { name: item.name })}</h1>
		<Field label={t('keys.name')} value={name} onInput={setName} focus hint={t('keys.rename.hint')} />
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn" onClick={onCancel}>{t('cancel')}</button><button class="btn primary wide" disabled={busy || !name.trim()}>{t('keys.rename.do')}</button></div>
	</form>;
};

const KeysTab = ({ state, reload, add, back, saving }: { state: AppState; reload: () => Promise<void>; add: () => void; back: () => void; saving?: boolean }) => {
	const [chosen, setChosen] = useState(state.active);
	const [doing, setDoing] = useState<'' | 'save' | 'show' | 'remove' | 'rename'>(saving ? 'save' : '');
	const [said, setSaid] = useState('');
	const item = state.keys.find(k => k.pubkey == chosen) || state.keys[0];
	const done = async (text = ''): Promise<void> => { await reload(); setDoing(''); setSaid(text); };
	const cancel = (): void => setDoing('');
	if (doing == 'save') return <SaveCopy item={item} onDone={done} onCancel={cancel} />;
	if (doing == 'show') return <Reveal item={item} onDone={cancel} />;
	if (doing == 'remove') return <Remove item={item} onDone={() => done()} onCancel={cancel} />;
	if (doing == 'rename') return <Rename item={item} onDone={() => done()} onCancel={cancel} />;
	return <>
		<Title text={t('keys.title')} back={back} />
		<ul>{state.keys.map(key => <li key={key.pubkey}><button type="button" class="row" aria-pressed={key.pubkey == item.pubkey} onClick={() => { setChosen(key.pubkey); setSaid(''); }}>
			<Avatar name={key.name} picture={key.picture} color={key.color} small />
			<span class="grow"><span>{key.name} {key.pubkey == state.active && <span class="chip">{t('keys.in-use')}</span>}</span><span class="mono">{shortNpub(key.pubkey)}</span></span>
			<span class={`state ${key.damaged ? 'bad' : key.backedUp ? 'ok' : 'warn'}`}>{t(key.damaged ? 'keys.damaged' : key.backedUp ? 'keys.backed-up' : 'keys.no-backup')}</span>
		</button></li>)}</ul>
		<div role="status">{said && <div class="note done"><p>{said}</p></div>}</div>
		{item.damaged && <div class="note danger"><p>{t('keys.damaged.hint', { name: item.name })}</p></div>}
		<div class="tight">
			<div class="named"><h2>{item.name}</h2><ColorPicker key={item.pubkey} item={item} reload={reload} /></div>
			<div class="actions">
				{item.pubkey != state.active && <button type="button" class="btn sm" onClick={async () => { await call('key.use', { pubkey: item.pubkey }); await reload(); }}>{t('keys.use')}</button>}
				<button type="button" class="btn sm" onClick={() => setDoing('rename')}>{t('keys.rename')}</button>
				{!item.backedUp && !item.damaged && <button type="button" class="btn sm" onClick={async () => { await call('key.saved', { pubkey: item.pubkey }); await reload(); }}>{t('keys.have-copy')}</button>}
				<button type="button" class="btn sm" onClick={() => setDoing('show')}>{t('keys.show')}</button>
				<button type="button" class="btn sm risky" onClick={() => setDoing('remove')}>{t('remove')}</button>
			</div>
			<p class="hint">{t('keys.show.hint')}</p>
		</div>
		<div class="actions"><button type="button" class="btn primary wide" onClick={() => setDoing('save')}>{t('keys.save')}</button><button type="button" class="btn" onClick={add}>{t('keys.add')}</button></div>
		<p class="hint">{t('keys.save.hint')}</p>
	</>;
};

export { PublicKey, CopyButton, Forgot, KeyForm, KeysTab };
