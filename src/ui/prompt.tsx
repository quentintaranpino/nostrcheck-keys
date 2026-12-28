/** The signing window. It shows one request at a time and sends back the answer. */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { describe } from '../shared/describe';
import { kindName } from '../shared/kinds';
import { plain, shortNpub } from '../shared/text';
import type { PromptRequest, PromptView } from '../shared/types';
import { Changes, Doubt, Long, Top, Unlock, api } from './parts';

const TIMES: [number, string][] = [[0, 'Only this time'], [3600, 'For one hour'], [86400, 'For one day'], [30 * 86400, 'For 30 days']];
// A window that has just changed must not take a click meant for what was there before.
const PAUSE = 700;

const port = api.runtime.connect({ name: 'prompt' });
port.onDisconnect.addListener(() => window.close());
setInterval(() => { try { port.postMessage({ ping: true }); } catch { window.close(); } }, 20000);

const Request = ({ request, waiting }: { request: PromptRequest; waiting: number }) => {
	const { id, origin, call, compare, otherKey } = request;
	const [full, setFull] = useState(false);
	const [seconds, setSeconds] = useState(request.canRemember && (call.method == 'getPublicKey' || call.method == 'getRelays') ? 30 * 86400 : 0);
	const [ready, setReady] = useState(false);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => { heading.current?.focus(); }, []);
	useEffect(() => {
		setReady(false);
		const timer = setTimeout(() => setReady(true), PAUSE);
		return () => clearTimeout(timer);
	// The line about what waits moves the answers when it comes or goes, so the pause begins again.
	}, [compare?.state, waiting > 1]);

	const { title, hint, facts, body, warnings } = useMemo(() => describe(call, origin, Math.floor(Date.now() / 1000)), [id]);
	const url = new URL(origin);
	const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
	const event = call.method == 'signEvent' ? call.event : null;
	const answer = (how: string): void => port.postMessage({ id, answer: how, seconds });
	const blocked = otherKey || !!compare && compare.state != 'ready';
	const allow = !event ? 'Allow' : seconds ? 'Sign' : 'Sign once';
	return <>
		<div class="asker"><span class="hint">This site asks</span><span class="host">{url.protocol == 'https:' ? url.host : origin}</span></div>
		<main class="body">
			<div class="tight"><h1 ref={heading} tabIndex={-1}>{title}</h1>{hint && <p class="hint">{hint}</p>}</div>
			{url.protocol != 'https:' && !isLocal && <div class="note"><p>This site has no secure connection. Someone on the network could be asking in its name.</p></div>}
			{otherKey && <div class="note danger"><p>The site expects another key, not the one in use. It can't be signed with {request.as}. Reject it, and change the key if you want to go on.</p></div>}
			{warnings.map(text => <div class="note danger" key={text}><p>{text}</p></div>)}
			{facts.length > 0 && <dl class="facts">{facts.map(([name, value]) => <><dt>{name}</dt><dd>{value}</dd></>)}</dl>}
			{body && <Long text={body} step={5000} />}
			{compare?.state == 'reading' && <p role="status">Reading your current copy from your relays…</p>}
			{compare?.state == 'failed' && <>
				<div class="note danger" role="alert"><p>Your current copy could not be read, so what would be lost is not known. It can't be signed like this.</p><button type="button" class="btn sm" onClick={() => answer('retry')}>Try again</button></div>
				<p class="hint">{compare.answered} of {compare.asked} relays answered.</p>
			</>}
			{compare?.state == 'ready' && <>
				{compare.first && <p>You have none yet, so this would be the first.</p>}
				{compare.diff.warning && <div class="note danger"><p>{compare.diff.warning}</p></div>}
				<Changes diff={compare.diff} />
				<Doubt heard={compare.heard} />
				{compare.older && <div class="note"><p>{compare.ahead ? 'Your current copy is dated in the future, so relays will probably ignore this one until then.' : 'It is not newer than your current copy, so relays will probably ignore it.'}</p></div>}
				<p class="hint">Compared with your current copy, read from {compare.heard.answered} of {compare.heard.asked} relays. Lists and profiles are asked every time.</p>
			</>}
			{event && <button type="button" class="btn sm start" aria-expanded={full} onClick={() => setFull(!full)}>{full ? 'Hide the full event' : 'Show the full event'}</button>}
			{event && full && <Long text={plain(JSON.stringify({ ...event, pubkey: request.pubkey }, null, 2), Infinity)} step={100000} code />}
		</main>
		<footer class="foot">
			{request.canRemember && !otherKey && <div class="field">
				<label for="remember">{event ? `Let this site sign without asking. ${kindName(event.kind)} only` : call.method.endsWith('encrypt') ? 'Let this site encrypt without asking' : 'Let this site see your public key'}</label>
				<select id="remember" value={seconds} onChange={e => setSeconds(Number(e.currentTarget.value))}>{TIMES.map(([value, text]) => <option value={value} key={value}>{text}</option>)}</select>
			</div>}
			<div class="actions">
				<button type="button" class="btn wide" onClick={() => answer('reject')}>Reject</button>
				{!blocked && <button type="button" class="btn primary wide" disabled={!ready} onClick={() => answer('allow')}>{allow}</button>}
			</div>
			{waiting > 1 && <div class="actions spread"><span class="hint">{waiting - 1} more waiting</span>{request.sameSite > 1 && <button type="button" class="btn sm" onClick={() => answer('stop')}>Reject all from this site</button>}</div>}
		</footer>
	</>;
};

const App = ({ view }: { view: PromptView | null }) => {
	const request = view?.request;
	if (!view || !request) return <Top title="Signing request" />;
	if (view.locked) return <>
		<Top title="Signing request"><span>Locked</span></Top>
		<div class="asker"><span class="hint">This site is waiting for an answer</span><span class="host">{request.origin.replace(/^https:\/\//, '')}</span></div>
		<main class="body">
			<p>Unlock to see what it asks.</p>
			<Unlock onOpen={() => undefined} />
			<button type="button" class="btn" onClick={() => port.postMessage({ id: request.id, answer: 'reject' })}>Reject</button>
		</main>
	</>;
	return <>
		<Top title="Signing request"><span title={shortNpub(request.pubkey)}>as <strong>{request.as}</strong></span></Top>
		<Request key={request.id} request={request} waiting={view.waiting} />
	</>;
};

const show = (view: PromptView | null): void => render(<App view={view} />, document.getElementById('app')!);
// Before the first paint, or the first message could arrive with nobody listening.
port.onMessage.addListener(show);
show(null);
