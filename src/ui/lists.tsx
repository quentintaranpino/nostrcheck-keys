import { useEffect, useState } from 'preact/hooks';
import { t } from '../shared/i18n';
import { normUrl, typedUrl } from '../shared/lists';
import { kindName } from '../shared/kinds';
import type { Lists, Published, RelayEntry, Review } from '../shared/types';
import { Changes, Doubt, Field, Problem, Title, call, useTask } from './parts';

const USES = [['write', 'lists.write'], ['read', 'lists.read'], ['inbox', 'lists.inbox']] as const;

const ListsTab = ({ first = 'relays', back }: { first?: 'relays' | 'servers'; back: () => void }) => {
	const [what, setWhat] = useState<'relays' | 'servers'>(first);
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
			if (!url) throw new Error(t(what == 'relays' ? 'error.relay-address' : 'error.server-address'));
			if (what == 'relays' ? relays.some(r => r.url == url) : servers.some(s => normUrl(s) == url)) throw new Error(t('error.on-list'));
			if (what == 'relays') setRelays([...relays, { url, read: true, write: true, inbox: false }]);
			else setServers([...servers, url]);
			setTyped('');
		});
	};
	const check = (): Promise<void> => task.run(async () => { setSaid(''); setReview(await call<Review>('review', { what, relays, servers, accepted, versions: lists?.versions })); });
	const publish = (): Promise<void> => task.run(async () => {
		try {
			const results = await call<Published[]>('publish', { token: review?.token });
			setSaid(results.map(r => r.accepted ? t('review.done', { what: kindName(r.kind), n: r.accepted, all: r.asked }) : t('review.failed', { what: kindName(r.kind) })).join(' '));
			await load();
		} finally { setReview(null); }
	});

	if (review) return <>
		<h1>{t('review.title')}</h1>
		{review.parts.map(part => <div class="stack" key={part.kind}>
			<div class="tight"><h3>{kindName(part.kind)}</h3>{part.first && <p class="hint">{t('review.first')}</p>}</div>
			{part.ahead && <div class="note"><p>{t('review.ahead')}</p></div>}
			{part.diff.warning && <div class="note danger"><p>{part.diff.warning}</p></div>}
			<Changes diff={part.diff} />
		</div>)}
		<Doubt heard={review.heard} />
		<p class="hint">{t('review.compared', { n: review.heard.answered, all: review.heard.asked })}</p>
		<div class="dock">
			<Problem text={task.error} />
			<div class="actions"><button type="button" class="btn wide" onClick={() => setReview(null)}>{t('review.back')}</button><button type="button" class="btn primary wide" disabled={task.busy} onClick={publish}>{task.busy ? t('review.publishing') : t('review.publish')}</button></div>
		</div>
	</>;

	const setUse = (url: string, use: 'read' | 'write' | 'inbox'): void => setRelays(relays.map(r => r.url == url ? { ...r, [use]: !r[use] } : r));
	const trust = lists?.trust[what];
	const readable = trust == 'sure' || trust == 'partly';
	return <>
		<Title text={t('lists.title')} back={back} />
		<div class="seg">
			<button type="button" aria-pressed={what == 'relays'} onClick={() => { setWhat('relays'); task.clear(); setSaid(''); }}>{t('lists.relays')}</button>
			<button type="button" aria-pressed={what == 'servers'} onClick={() => { setWhat('servers'); task.clear(); setSaid(''); }}>{t('lists.servers')}</button>
		</div>
		<div role="status">{said && <div class="note done"><p>{said}</p></div>}</div>
		{!lists && !reading.error && <p class="hint" role="status">{t('lists.reading')}</p>}
		<Problem text={reading.error} />
		{lists && !readable && <>
			<div class="note danger" role="alert"><p>{t('lists.unread')}</p><button type="button" class="btn sm" onClick={load}>{t('try-again')}</button></div>
			<p class="hint">{t('lists.answered', { n: lists.answered, all: lists.asked })}</p>
		</>}
		{lists && trust == 'partly' && <div class="note danger"><p>{lists.quiet.length ? t('lists.quiet', { list: lists.quiet.join(', ') }) : t('lists.quiet-some')}</p><label class="check"><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.currentTarget.checked)} /><span>{t('lists.go-on')}</span></label></div>}
		{lists && readable && <>
			{what == 'relays' && (relays.length ? <ul>{relays.map(relay => <li class="entry" key={relay.url}>
				<span class="mono">{relay.url}</span>
				<div>
					<span class="chips">{USES.map(([use, label]) => <button type="button" class="chip" key={use} aria-pressed={relay[use]} aria-label={`${t(label)} ${relay.url}`} onClick={() => setUse(relay.url, use)}>{t(label)}</button>)}</span>
					<button type="button" class="btn sm" aria-label={t('lists.remove', { url: relay.url })} onClick={() => setRelays(relays.filter(r => r != relay))}>{t('remove')}</button>
				</div>
			</li>)}</ul> : <p>{t('lists.no-relays')}</p>)}
			{what == 'servers' && (servers.length ? <ol>{servers.map((url, i) => <li class="entry" key={url}>
				<div class="tight start"><span class="mono">{url}</span><span class="hint">{t(i == 0 ? 'lists.first' : 'lists.copies')}</span></div>
				<div><span class="actions">
					{i > 0 && <button type="button" class="btn sm" aria-label={t('lists.make-first-named', { url })} onClick={() => setServers([url, ...servers.filter(s => s != url)])}>{t('lists.make-first')}</button>}
				</span><button type="button" class="btn sm" aria-label={t('lists.remove', { url })} onClick={() => setServers(servers.filter(s => s != url))}>{t('remove')}</button></div>
			</li>)}</ol> : <p>{t('lists.no-servers')}</p>)}
			<form onSubmit={add}><Field label={t(what == 'relays' ? 'lists.add-relay' : 'lists.add-server')} value={typed} onInput={setTyped} mono placeholder={what == 'relays' ? 'wss://' : 'https://'} action={<button class="btn sm" disabled={!typed.trim()}>{t('add')}</button>} /></form>
			{what == 'relays' && <p class="hint">{t('lists.uses')}</p>}
			<p class="hint">{t('lists.read-from', { n: lists.answered, all: lists.asked })}</p>
			<div class="dock">
				<Problem text={task.error} />
				<button type="button" class="btn primary" disabled={task.busy || trust == 'partly' && !accepted} onClick={check}>{task.busy ? t('lists.reading-one') : t('lists.review')}</button>
			</div>
		</>}
	</>;
};

export { ListsTab };
