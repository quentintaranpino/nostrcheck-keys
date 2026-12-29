import { getPublicKey } from 'nostr-tools/pure';
import { decode } from 'nostr-tools/nip19';
import { hexToBytes } from 'nostr-tools/utils';
import { useEffect, useRef, useState } from 'preact/hooks';
import { t, type Key } from '../shared/i18n';
import { npub, shortNpub } from '../shared/text';
import type { AppState, KeyInfo } from '../shared/types';
import { Avatar, Field, Icon, Problem, Rich, Title, call, useDrop, useTask } from './parts';

const MIN = 10;

/** The npub of a private key in hex. A public key in hex looks the same, so the person has to see which one comes out. */
const npubOfHex = (text: string): string => {
	if (!/^[0-9a-f]{64}$/i.test(text.trim())) return '';
	try { return shortNpub(getPublicKey(hexToBytes(text.trim().toLowerCase()))); } catch { return ''; }
};

/** Shorter, to leave room for the icons of the row. */
const tinyNpub = (pubkey: string): string => { const full = npub(pubkey); return `${full.slice(0, 9)}…${full.slice(-5)}`; };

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
	const { error, run } = useTask();
	const { open, setOpen, close, box } = useDrop('.colors [aria-pressed="true"]');
	const choose = (color: number): void => { close(); run(async () => { await call('key.color', { pubkey: item.pubkey, color }); await reload(); }); };
	const label = t('keys.color', { name: item.name, color: t(COLORS[item.color]) });
	return <div ref={box}>
		<button type="button" class="ib" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="dropper" /></button>
		{open && <div class="colors" role="group" aria-label={label}>{COLORS.map((name, color) => <button type="button" key={name} class={`c${color}`} title={t(name)} aria-label={t(name)} aria-pressed={item.color == color} onClick={() => choose(color)} />)}</div>}
		<Problem text={error} />
	</div>;
};

type Step = 'save' | 'show' | 'remove';

/** What is done once in a while, with its name written, and taking the key out apart from the rest. */
const More = ({ item, go }: { item: KeyInfo; go: (step: Step) => void }) => {
	const { open, setOpen, box } = useDrop('.menu button');
	const label = t('keys.more', { name: item.name });
	return <div ref={box}>
		<button type="button" class="ib" aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="more" /></button>
		{open && <div class="menu" role="group" aria-label={label}>
			{item.backedUp && !item.damaged && <button type="button" onClick={() => go('save')}><Icon name="save" />{t('keys.save-again')}</button>}
			{!item.damaged && <button type="button" onClick={() => go('show')}><Icon name="eye" />{t('keys.show')}</button>}
			<button type="button" class="risk" onClick={() => go('remove')}><Icon name="close" />{t('remove')}</button>
		</div>}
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

/** The name turns into a box in its own row. Enter keeps it and Escape leaves it as it was. */
const Rename = ({ item, onDone }: { item: KeyInfo; onDone: (changed: boolean) => void }) => {
	const [name, setName] = useState(item.name);
	const { busy, error, run } = useTask();
	const input = useRef<HTMLInputElement>(null);
	useEffect(() => { input.current?.select(); }, []);
	const save = (event: Event): void => {
		event.preventDefault();
		if (name.trim() == item.name) return onDone(false);
		if (name.trim()) run(async () => { await call('key.rename', { pubkey: item.pubkey, name }); onDone(true); });
	};
	// In the popup, Escape would close all of it.
	const leave = (event: KeyboardEvent): void => { if (event.key == 'Escape') { event.preventDefault(); onDone(false); } };
	return <form class="naming" onSubmit={save} onKeyDown={leave}>
		<Avatar name={item.name} picture={item.picture} color={item.color} small />
		<input ref={input} class="ren" value={name} aria-label={t('keys.name')} spellcheck={false} autocomplete="off" onInput={event => setName(event.currentTarget.value)} />
		<button class="ib" aria-label={t('keys.rename.do')} title={t('keys.rename.do')} disabled={busy || !name.trim()}><Icon name="check" /></button>
		<button type="button" class="ib" aria-label={t('cancel')} title={t('cancel')} onClick={() => onDone(false)}><Icon name="close" /></button>
		<Problem text={error} />
	</form>;
};

const KeysTab = ({ state, reload, add, back, saving }: { state: AppState; reload: () => Promise<void>; add: () => void; back: () => void; saving?: boolean }) => {
	const [doing, setDoing] = useState<{ step: Step; pubkey: string } | null>(saving ? { step: 'save', pubkey: state.active } : null);
	const [naming, setNaming] = useState('');
	const [said, setSaid] = useState('');
	const [focus, setFocus] = useState('');
	const { error, run } = useTask();
	const list = useRef<HTMLUListElement>(null);
	// Back from a step, the focus is where it was.
	useEffect(() => {
		if (!focus) return;
		(list.current?.querySelector<HTMLElement>(`[data-at="${focus}"]`) || list.current?.querySelector<HTMLElement>('li'))?.focus();
		setFocus('');
	}, [focus]);
	const item = doing && state.keys.find(key => key.pubkey == doing.pubkey);
	const leave = (text = ''): void => { setFocus(doing?.pubkey || ''); setDoing(null); setSaid(text); };
	const done = async (text = ''): Promise<void> => { await reload(); leave(text); };
	const cancel = (): void => leave();
	if (item && doing.step == 'save') return <SaveCopy item={item} onDone={done} onCancel={cancel} />;
	if (item && doing.step == 'show') return <Reveal item={item} onDone={cancel} />;
	if (item && doing.step == 'remove') return <Remove item={item} onDone={() => done()} onCancel={cancel} />;
	const go = (step: Step, pubkey: string): void => { setSaid(''); setNaming(''); setDoing({ step, pubkey }); };
	const tell = (what: string, pubkey: string): void => { setSaid(''); run(async () => { await call(what, { pubkey }); await reload(); setFocus(pubkey); }); };
	return <>
		<Title text={t('keys.title')} back={back} />
		<div role="status">{said && <div class="note done"><p>{said}</p></div>}</div>
		<Problem text={error} />
		<ul class="keys" ref={list}>
			{state.keys.map(key => <li key={key.pubkey} data-at={key.pubkey} tabIndex={-1}>
				{naming == key.pubkey ? <Rename item={key} onDone={async changed => { if (changed) await reload(); setNaming(''); setFocus(`${key.pubkey}-name`); }} /> : <>
					<Avatar name={key.name} picture={key.picture} color={key.color} small />
					<div class="ktext">
						<div class="line"><span class="name" title={key.name}>{key.name}</span>{key.pubkey == state.active ? <span class="now">{t('keys.in-use')}</span> : <button type="button" class="chip" aria-label={t('you.use-named', { name: key.name })} onClick={() => tell('key.use', key.pubkey)}>{t('you.use')}</button>}</div>
						<div class="line"><span class="mono" title={npub(key.pubkey)}>{tinyNpub(key.pubkey)}</span><span class={`state ${key.damaged ? 'bad' : key.backedUp ? 'ok' : 'warn'}`}>{t(key.damaged ? 'keys.damaged' : key.backedUp ? 'keys.backed-up' : 'keys.no-backup')}</span></div>
					</div>
					<div class="acts">
						<ColorPicker item={key} reload={reload} />
						<button type="button" class="ib" data-at={`${key.pubkey}-name`} aria-label={t('keys.rename-named', { name: key.name })} title={t('keys.rename-named', { name: key.name })} onClick={() => { setSaid(''); setNaming(key.pubkey); }}><Icon name="pencil" /></button>
						<More item={key} go={step => go(step, key.pubkey)} />
					</div>
					{key.damaged ? <div class="note danger"><p>{t('keys.damaged.hint', { name: key.name })}</p></div> : !key.backedUp && <div class="under"><button type="button" class="btn sm primary" onClick={() => go('save', key.pubkey)}>{t('you.save')}</button><button type="button" class="link" onClick={() => tell('key.saved', key.pubkey)}>{t('keys.have-one')}</button></div>}
				</>}
			</li>)}
			<li><button type="button" class="addrow" onClick={add}><span aria-hidden="true"><Icon name="plus" /></span>{t('keys.add')}</button></li>
		</ul>
	</>;
};

export { PublicKey, CopyButton, Forgot, KeyForm, KeysTab };
