import { getPublicKey } from 'nostr-tools/pure';
import { hexToBytes } from 'nostr-tools/utils';
import { useEffect, useState } from 'preact/hooks';
import { npub, shortNpub } from '../shared/text';
import type { AppState, KeyInfo } from '../shared/types';
import { CopyButton } from './identity';
import { Avatar, Field, Problem, call, useTask } from './parts';

const MIN = 10;

/** The npub of a private key in hex. A public key in hex looks the same, so the person has to see which one comes out. */
const npubOfHex = (text: string): string => {
	if (!/^[0-9a-f]{64}$/i.test(text.trim())) return '';
	try { return shortNpub(getPublicKey(hexToBytes(text.trim().toLowerCase()))); } catch { return ''; }
};

/** A new key or one that already exists. The first one also sets the password. */
const KeyForm = ({ first, onDone }: { first?: boolean; onDone: () => void }) => {
	const [how, setHow] = useState<'create' | 'import'>('create');
	const [name, setName] = useState('');
	const [text, setText] = useState('');
	const [copyPassword, setCopyPassword] = useState('');
	const [password, setPassword] = useState('');
	const [again, setAgain] = useState('');
	const { busy, error, run, clear } = useTask();
	const isCopy = text.trim().startsWith('ncryptsec1');
	const fromHex = how == 'import' ? npubOfHex(text) : '';
	const submit = (event: Event): void => {
		event.preventDefault();
		run(async () => {
			if (first && password.length < MIN) throw new Error(`Use ${MIN} characters or more for the password.`);
			if (first && password != again) throw new Error('The two passwords are not the same.');
			await (how == 'create' ? call('key.create', { name, password }) : call('key.import', { text, copyPassword, name, password }));
			onDone();
		});
	};
	return <>
		<div class="tight">
			<h1>{first ? 'Your keys, on your device' : 'Add a key'}</h1>
			{first && <p class="hint">They are encrypted here with your password and never leave this browser. Reading your profile and lists shows your IP address to your relays.</p>}
		</div>
		<div class="seg">
			<button type="button" aria-pressed={how == 'create'} onClick={() => { setHow('create'); clear(); }}>New key</button>
			<button type="button" aria-pressed={how == 'import'} onClick={() => { setHow('import'); clear(); }}>I have one</button>
		</div>
		<form class="stack" onSubmit={submit}>
			{how == 'import' && <Field label="Private key" value={text} onInput={setText} secret fresh mono hint="It starts with nsec1, or with ncryptsec1 if it is a protected copy. In hex it is 64 characters." />}
			{fromHex && <div class="note" role="status"><p>This is the key of <span class="mono">{fromHex}</span>. If that is not you, you pasted a public key.</p></div>}
			{how == 'import' && isCopy && <Field label="Password of that copy" value={copyPassword} onInput={setCopyPassword} secret />}
			<Field label="Name for this key" value={name} onInput={setName} placeholder="Only you see it" />
			<Field label={first ? 'New password' : 'Your password'} value={password} onInput={setPassword} secret fresh={first} hint={first ? `${MIN} characters or more. Nobody can recover it for you.` : 'The one you unlock with.'} />
			{first && <Field label="Repeat the password" value={again} onInput={setAgain} secret fresh />}
			<Problem text={error} />
			<button class="btn primary" disabled={busy || !password || how == 'import' && !text.trim()}>{busy ? 'Encrypting…' : how == 'create' ? 'Create the key' : 'Add the key'}</button>
		</form>
	</>;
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
		<div class="tight"><h1>Forgot the password?</h1><p class="hint">Nobody can recover it. You can start again and import your keys from the copies you saved.</p></div>
		<ul>{keys.map(key => <li key={key.pubkey} class="row">
			<Avatar name={key.name} small />
			<span class="grow"><span>{key.name}</span><span class="mono">{shortNpub(key.pubkey)}</span></span>
			{key.damaged ? <span class="state bad">Damaged</span> : <button type="button" class="btn sm" aria-label={`Save the encrypted copy of ${key.name}`} onClick={() => run(async () => download(fileOf(key.pubkey), await call<string>('key.sealed', { pubkey: key.pubkey })))}>Save copy</button>}
		</li>)}</ul>
		<p class="hint">These copies open only with the forgotten password. Save them in case you remember it one day.</p>
		<div class="note danger"><p>Starting again erases {keys.length == 1 ? 'this key' : `these ${keys.length} keys`} and what sites may do from this browser. A key without another copy is lost for good, with its followers and its name.</p></div>
		<label class="choice"><input type="checkbox" checked={sure} onChange={event => setSure(event.currentTarget.checked)} /><span class="grow">I have my keys somewhere else, or I accept losing them</span></label>
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn wide" onClick={onCancel}>Go back</button><button type="button" class="btn risky wide" disabled={!sure || busy} onClick={() => run(async () => { await call('erase', { sure }); onDone(); })}>Erase and start again</button></div>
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
			if (another && filePassword != again) throw new Error('The two passwords for the file are not the same.');
			const text = await call<string>('key.export', { pubkey: item.pubkey, password, filePassword: another ? filePassword : password });
			download(file, text);
			setSaved(true);
		});
	};
	// The browser doesn't tell whether the file was kept, so the person says it.
	if (saved) return <div class="stack">
		<div class="tight"><h1>Did you keep the file?</h1><p class="hint">It goes to your browser's downloads folder as <span class="mono nowrap">{file}</span></p></div>
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn wide" onClick={() => onDone('The copy was not kept. Save it again when you can.')}>No</button><button type="button" class="btn primary wide" disabled={busy} onClick={() => run(async () => { await call('key.saved', { pubkey: item.pubkey }); onDone(`Saved as ${file}. Keep it where you will find it.`); })}>Yes, I have it</button></div>
	</div>;
	return <form class="stack" onSubmit={submit}>
		<div class="tight"><h1>Save a copy of {item.name}</h1><p class="hint">A protected file (ncryptsec). Any Nostr app that reads that format can open it.</p></div>
		<Field label="Your password" value={password} onInput={setPassword} secret focus hint="The one you unlock with." />
		<fieldset class="choices">
			<legend>Protect the file with</legend>
			<label class="choice"><input type="radio" name="file-password" checked={!another} onChange={() => choose(false)} /><span class="grow"><span>This same password</span><span class="hint">One thing to remember. Whoever finds the file and guesses it has the key.</span></span></label>
			<label class="choice"><input type="radio" name="file-password" checked={another} onChange={() => choose(true)} /><span class="grow"><span>Another password</span><span class="hint">Safer if the file goes to a cloud or to another person.</span></span></label>
		</fieldset>
		{another && <Field label="Password for the file" value={filePassword} onInput={setFilePassword} secret fresh hint={`${MIN} characters or more. Without it the file is useless.`} />}
		{another && <Field label="Repeat the password for the file" value={again} onInput={setAgain} secret fresh />}
		<p class="hint">The file goes to your browser's downloads folder as <span class="mono nowrap">{file}</span></p>
		<div class="dock">
			<Problem text={error} />
			<div class="actions"><button type="button" class="btn" onClick={onCancel}>Cancel</button><button class="btn primary wide" disabled={busy || !password || another && !filePassword}>{busy ? 'Encrypting…' : 'Save the file'}</button></div>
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
		<div class="tight"><h1>Private key of {item.name}</h1><p class="hint">Whoever has it is you, forever. It is hidden again in one minute.</p></div>
		<div class="quote mono">{secret}</div>
		<div class="actions"><CopyButton text={secret} label="Copy the private key" /><button type="button" class="btn sm" onClick={onDone}>Hide</button></div>
	</div>;
	return <form class="stack" onSubmit={event => { event.preventDefault(); run(async () => { setSecret(await call<string>('key.reveal', { pubkey: item.pubkey, password })); setPassword(''); }); }}>
		<div class="tight"><h1>Show the private key of {item.name}</h1><p class="hint">No site or person needs it to help you. A protected copy is safer to keep.</p></div>
		<Field label="Your password" value={password} onInput={setPassword} secret focus />
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn" onClick={onDone}>Cancel</button><button class="btn primary wide" disabled={busy || !password}>{busy ? 'Checking…' : 'Show it'}</button></div>
	</form>;
};

const Remove = ({ item, onDone, onCancel }: { item: KeyInfo; onDone: () => void; onCancel: () => void }) => {
	const [sure, setSure] = useState(false);
	const { busy, error, run } = useTask();
	return <form class="stack" onSubmit={event => { event.preventDefault(); run(async () => { await call('key.remove', { pubkey: item.pubkey }); onDone(); }); }}>
		<div class="tight"><h1>Remove {item.name} from this browser</h1><p class="mono">{shortNpub(item.pubkey)}</p></div>
		<div class="note danger"><p>{item.backedUp ? 'Without the copy you saved and its password, this key can\'t be recovered.' : 'This key has no backup. Once removed, nobody can recover it.'}</p></div>
		<label class="check"><input type="checkbox" checked={sure} onChange={event => setSure(event.currentTarget.checked)} /><span>I have this key somewhere else, or I don't need it any more</span></label>
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn wide" onClick={onCancel}>Keep it</button><button class="btn risky wide" disabled={!sure || busy}>Remove it</button></div>
	</form>;
};

const Rename = ({ item, onDone, onCancel }: { item: KeyInfo; onDone: () => void; onCancel: () => void }) => {
	const [name, setName] = useState(item.name);
	const { busy, error, run } = useTask();
	return <form class="stack" onSubmit={event => { event.preventDefault(); run(async () => { await call('key.rename', { pubkey: item.pubkey, name }); onDone(); }); }}>
		<h1>Rename {item.name}</h1>
		<Field label="Name for this key" value={name} onInput={setName} focus hint="Only you see it. Your profile stays the same." />
		<Problem text={error} />
		<div class="actions"><button type="button" class="btn" onClick={onCancel}>Cancel</button><button class="btn primary wide" disabled={busy || !name.trim()}>Save the name</button></div>
	</form>;
};

const KeysTab = ({ state, reload, add }: { state: AppState; reload: () => Promise<void>; add: () => void }) => {
	const [chosen, setChosen] = useState(state.active);
	const [doing, setDoing] = useState<'' | 'save' | 'show' | 'remove' | 'rename'>('');
	const [said, setSaid] = useState('');
	const item = state.keys.find(k => k.pubkey == chosen) || state.keys[0];
	const done = async (text = ''): Promise<void> => { await reload(); setDoing(''); setSaid(text); };
	const cancel = (): void => setDoing('');
	if (doing == 'save') return <SaveCopy item={item} onDone={done} onCancel={cancel} />;
	if (doing == 'show') return <Reveal item={item} onDone={cancel} />;
	if (doing == 'remove') return <Remove item={item} onDone={() => done()} onCancel={cancel} />;
	if (doing == 'rename') return <Rename item={item} onDone={() => done()} onCancel={cancel} />;
	return <>
		<ul>{state.keys.map(key => <li key={key.pubkey}><button type="button" class="row" aria-pressed={key.pubkey == item.pubkey} onClick={() => { setChosen(key.pubkey); setSaid(''); }}>
			<Avatar name={key.name} small />
			<span class="grow"><span>{key.name} {key.pubkey == state.active && <span class="chip">In use</span>}</span><span class="mono">{shortNpub(key.pubkey)}</span></span>
			<span class={`state ${key.damaged ? 'bad' : key.backedUp ? 'ok' : 'warn'}`}>{key.damaged ? 'Damaged' : key.backedUp ? 'Backed up' : 'No backup'}</span>
		</button></li>)}</ul>
		<div role="status">{said && <div class="note done"><p>{said}</p></div>}</div>
		{item.damaged && <div class="note danger"><p>The stored copy of {item.name} is damaged and can't be opened. Remove it, and import the key again from the copy you saved.</p></div>}
		<div class="tight">
			<h2>{item.name}</h2>
			<div class="actions">
				{item.pubkey != state.active && <button type="button" class="btn sm" onClick={async () => { await call('key.use', { pubkey: item.pubkey }); await reload(); }}>Use this key</button>}
				<button type="button" class="btn sm" onClick={() => setDoing('rename')}>Rename</button>
				{!item.backedUp && !item.damaged && <button type="button" class="btn sm" onClick={async () => { await call('key.saved', { pubkey: item.pubkey }); await reload(); }}>I have a copy</button>}
				<button type="button" class="btn sm" onClick={() => setDoing('show')}>Show the private key</button>
				<button type="button" class="btn sm risky" onClick={() => setDoing('remove')}>Remove</button>
			</div>
			<p class="hint">Showing it asks for your password again.</p>
		</div>
		<div class="actions"><button type="button" class="btn primary wide" onClick={() => setDoing('save')}>Save a protected copy</button><button type="button" class="btn" onClick={add}>Add a key</button></div>
		<p class="hint">The copy is a protected file (ncryptsec). Any Nostr app that reads that format can open it.</p>
	</>;
};

export { Forgot, KeyForm, KeysTab };
