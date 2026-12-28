import { useEffect, useState } from 'preact/hooks';
import { normUrl, typedUrl } from '../shared/lists';
import { kindName } from '../shared/kinds';
import type { Lists, Published, RelayEntry, Review } from '../shared/types';
import { Changes, Doubt, Field, Problem, call, useTask } from './parts';

const USES = [['write', 'Write'], ['read', 'Read'], ['inbox', 'Inbox']] as const;

const ListsTab = () => {
	const [what, setWhat] = useState<'relays' | 'servers'>('relays');
	const [lists, setLists] = useState<Lists | null>(null);
	const [relays, setRelays] = useState<RelayEntry[]>([]);
	const [servers, setServers] = useState<string[]>([]);
	const [typed, setTyped] = useState('');
	const [review, setReview] = useState<Review | null>(null);
	const [said, setSaid] = useState('');
	const [accepted, setAccepted] = useState(false);
	const reading = useTask();
	const task = useTask();

	const load = (): Promise<void> => reading.run(async () => {
		setLists(null);
		setAccepted(false);
		const found = await call<Lists>('identity');
		setLists(found);
		setRelays(found.relays);
		setServers(found.servers);
	});
	useEffect(() => { load(); }, []);

	const add = (event: Event): void => {
		event.preventDefault();
		task.run(async () => {
			const url = typedUrl(typed, what == 'relays' ? 'wss' : 'https');
			if (!url) throw new Error(what == 'relays' ? 'That is not a relay address. It looks like wss://relay.example.com.' : 'That is not a file server address. It looks like https://files.example.com.');
			if (what == 'relays' ? relays.some(r => r.url == url) : servers.some(s => normUrl(s) == url)) throw new Error('It is already on the list.');
			if (what == 'relays') setRelays([...relays, { url, read: true, write: true, inbox: false }]);
			else setServers([...servers, url]);
			setTyped('');
		});
	};
	const check = (): Promise<void> => task.run(async () => { setSaid(''); setReview(await call<Review>('review', { what, relays, servers, accepted, versions: lists?.versions })); });
	const publish = (): Promise<void> => task.run(async () => {
		try {
			const results = await call<Published[]>('publish', { token: review?.token });
			setSaid(results.map(r => r.accepted ? `${kindName(r.kind)} published. ${r.accepted} of ${r.asked} relays took it.` : `No relay took the ${kindName(r.kind).toLowerCase()}. Try again.`).join(' '));
			await load();
		} finally { setReview(null); }
	});

	if (review) return <>
		<h1>Review the change</h1>
		{review.parts.map(part => <div class="stack" key={part.kind}>
			<div class="tight"><h3>{kindName(part.kind)}</h3>{part.first && <p class="hint">You have none yet, so this will be the first.</p>}</div>
			{part.ahead && <div class="note"><p>Your current list is dated in the future. The new one takes a date just after it, and some relays may refuse it.</p></div>}
			{part.diff.warning && <div class="note danger"><p>{part.diff.warning}</p></div>}
			<Changes diff={part.diff} />
		</div>)}
		<Doubt heard={review.heard} />
		<p class="hint">Compared with your current lists, read from {review.heard.answered} of {review.heard.asked} relays. The result is public.</p>
		<div class="dock">
			<Problem text={task.error} />
			<div class="actions"><button type="button" class="btn wide" onClick={() => setReview(null)}>Go back</button><button type="button" class="btn primary wide" disabled={task.busy} onClick={publish}>{task.busy ? 'Publishing…' : 'Publish'}</button></div>
		</div>
	</>;

	const setUse = (url: string, use: 'read' | 'write' | 'inbox'): void => setRelays(relays.map(r => r.url == url ? { ...r, [use]: !r[use] } : r));
	const trust = lists?.trust[what];
	const readable = trust == 'sure' || trust == 'partly';
	return <>
		<div class="seg">
			<button type="button" aria-pressed={what == 'relays'} onClick={() => { setWhat('relays'); task.clear(); setSaid(''); }}>Relays</button>
			<button type="button" aria-pressed={what == 'servers'} onClick={() => { setWhat('servers'); task.clear(); setSaid(''); }}>File servers</button>
		</div>
		<div role="status">{said && <div class="note done"><p>{said}</p></div>}</div>
		{!lists && !reading.error && <p class="hint" role="status">Reading your lists from your relays…</p>}
		<Problem text={reading.error} />
		{lists && !readable && <>
			<div class="note danger" role="alert"><p>Not enough relays answered, so your lists can't be changed now. Nothing was published.</p><button type="button" class="btn sm" onClick={load}>Try again</button></div>
			<p class="hint">{lists.answered} of {lists.asked} relays answered.</p>
		</>}
		{lists && trust == 'partly' && <div class="note danger"><p>{lists.quiet.length ? `These relays of yours did not answer. ${lists.quiet.join(', ')}. If one of them has a newer list, what is only there would be lost.` : 'Not enough of your own relays answered. If one of them has a newer list, what is only there would be lost.'}</p><label class="check"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.currentTarget.checked)} /><span>Go on with the list the others have</span></label></div>}
		{lists && readable && <>
			{what == 'relays' && (relays.length ? <ul>{relays.map(relay => <li class="entry" key={relay.url}>
				<span class="mono">{relay.url}</span>
				<div>
					<span class="chips">{USES.map(([use, label]) => <button type="button" class="chip" key={use} aria-pressed={relay[use]} aria-label={`${label} ${relay.url}`} onClick={() => setUse(relay.url, use)}>{label}</button>)}</span>
					<button type="button" class="btn sm" aria-label={`Remove ${relay.url}`} onClick={() => setRelays(relays.filter(r => r != relay))}>Remove</button>
				</div>
			</li>)}</ul> : <p>You have no relay list. Add the relays you use, and apps will know where to find you.</p>)}
			{what == 'servers' && (servers.length ? <ol>{servers.map((url, i) => <li class="entry" key={url}>
				<div class="tight start"><span class="mono">{url}</span><span class="hint">{i == 0 ? 'First. Apps upload here' : 'Keeps copies'}</span></div>
				<div><span class="actions">
					{i > 0 && <button type="button" class="btn sm" aria-label={`Make ${url} the first`} onClick={() => setServers([url, ...servers.filter(s => s != url)])}>Make first</button>}
				</span><button type="button" class="btn sm" aria-label={`Remove ${url}`} onClick={() => setServers(servers.filter(s => s != url))}>Remove</button></div>
			</li>)}</ol> : <p>You have no file servers on your list. Add one, and apps will upload there.</p>)}
			<form onSubmit={add}><Field label={what == 'relays' ? 'Add a relay' : 'Add a file server'} value={typed} onInput={setTyped} mono placeholder={what == 'relays' ? 'wss://' : 'https://'} action={<button class="btn sm" disabled={!typed.trim()}>Add</button>} /></form>
			{what == 'relays' && <p class="hint">Write is where your notes go, Read is where others reach you, Inbox is for private messages.</p>}
			<p class="hint">Your current lists were read from {lists.answered} of {lists.asked} relays.</p>
			<div class="dock">
				<Problem text={task.error} />
				<button type="button" class="btn primary" disabled={task.busy || trust == 'partly' && !accepted} onClick={check}>{task.busy ? 'Reading your current list…' : 'Review and publish'}</button>
			</div>
		</>}
	</>;
};

export { ListsTab };
