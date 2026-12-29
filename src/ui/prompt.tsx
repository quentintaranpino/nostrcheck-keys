/** Where a site asks. In the popup of the toolbar or in a window of its own, one request at a time. */
import { render } from 'preact';
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import { describe } from '../shared/describe';
import { isGrave } from '../shared/diff';
import { lower, setLanguage, t, type Key } from '../shared/i18n';
import { kindName } from '../shared/kinds';
import { plain, shortNpub } from '../shared/text';
import type { Compare, PromptRequest, PromptView } from '../shared/types';
import { Band, Changes, Doubt, Long, Top, Unlock, api, fitPopup, number, sameVersion } from './parts';

const TIMES: [number, Key][] = [[3600, 'ask.hour'], [86400, 'ask.day'], [7 * 86400, 'ask.week'], [30 * 86400, 'ask.month']];
// A window that has just changed must not take a click meant for what was there before.
const PAUSE = 700;

// The popup has the size of what is in it, and a window the one the person gave it.
if (location.search == '?popup') { document.body.classList.add('inside'); fitPopup(); }

sameVersion();

const port = api.runtime.connect({ name: 'prompt' });
port.onDisconnect.addListener(() => window.close());
setInterval(() => { try { port.postMessage({ ping: true }); } catch { window.close(); } }, 20000);

const Asker = ({ request, grave }: { request: PromptRequest; grave?: boolean }) => <Band color={request.color} grave={grave} name={request.as} picture={request.picture} origin={request.origin} text={t('ask.as', { name: request.as })} hint={shortNpub(request.pubkey)} />;

const graveTitle = (kind: number, { before, after, removed }: Extract<Compare, { state: 'ready' }>['diff']): string => kind == 3 ? after ? t('grave.follows.some', { n: removed }) : t('grave.follows.all') : after || !before || kind == 0 ? '' : t('grave.empty');

const Request = ({ request, waiting }: { request: PromptRequest; waiting: number }) => {
	const { id, origin, call, compare, otherKey } = request;
	const [full, setFull] = useState(false);
	const [seconds, setSeconds] = useState((call.method.endsWith('decrypt') ? 7 : 30) * 86400);
	const [all, setAll] = useState(!request.canRemember);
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
	const answer = (how: string, time = 0): void => port.postMessage({ id, answer: how, seconds: time, all: time > 0 && all });
	const blocked = otherKey || !!compare && compare.state != 'ready';
	const diff = compare?.state == 'ready' ? compare.diff : null;
	const grave = !!event && !!diff && isGrave(event.kind, diff);
	const keeps = (request.canRemember || request.canAll) && !blocked;
	// To see the public key, going on allowing it is what is usual.
	const mainKeep = keeps && (call.method == 'getPublicKey' || call.method == 'getRelays');
	const allow = t(event ? grave ? 'ask.sign-anyway' : 'ask.sign-once' : keeps ? 'ask.allow-once' : 'ask.allow');
	const main = `btn key c${request.color || 0} wide`;
	return <>
		<Asker request={request} grave={grave} />
		<main class="body">
			<div class="tight"><h1 ref={heading} tabIndex={-1}>{grave && graveTitle(event.kind, diff) || title}</h1>{hint && <p class="hint">{hint}</p>}</div>
			{grave && diff.removed > 0 && event.kind != 0 && <div class="numbers"><p aria-label={t('grave.numbers', { before: diff.before, after: diff.after })}><span>{number(diff.before)}</span><i aria-hidden="true" /><span>{number(diff.after)}</span></p><p class="hint">{t(event.kind == 3 ? 'grave.people' : 'grave.entries')}</p></div>}
			{url.protocol != 'https:' && !isLocal && <div class="note"><p>{t('ask.insecure')}</p></div>}
			{otherKey && <div class="note danger"><p>{t('ask.other-key', { name: request.as })}</p></div>}
			{warnings.map(text => <div class="note danger" key={text}><p>{text}</p></div>)}
			{facts.length > 0 && <dl class="facts">{facts.map(([name, value]) => <><dt>{name}</dt><dd>{value}</dd></>)}</dl>}
			{body && <Long text={body} step={5000} />}
			{compare?.state == 'reading' && <p role="status">{t('ask.reading')}</p>}
			{compare?.state == 'failed' && <>
				<div class="note danger" role="alert"><p>{t('ask.unread')}</p><button type="button" class="btn sm" onClick={() => answer('retry')}>{t('try-again')}</button></div>
				<p class="hint">{t('lists.answered', { n: compare.answered, all: compare.asked })}</p>
			</>}
			{compare?.state == 'ready' && <>
				{compare.first && <p>{t('ask.first')}</p>}
				{compare.diff.warning && <div class="note danger"><p>{compare.diff.warning}</p></div>}
				<Changes diff={compare.diff} />
				<Doubt heard={compare.heard} />
				{compare.older && <div class="note"><p>{t(compare.ahead ? 'ask.ahead' : 'ask.older')}</p></div>}
				<p class="hint">{t('ask.compared', { n: compare.heard.answered, all: compare.heard.asked })}</p>
			</>}
			{event && <button type="button" class="btn sm start" aria-expanded={full} onClick={() => setFull(!full)}>{t(full ? 'ask.full.hide' : 'ask.full')}</button>}
			{event && full && <Long text={plain(JSON.stringify({ ...event, pubkey: request.pubkey }, null, 2), Infinity)} step={100000} code />}
		</main>
		<footer class="foot">
			{keeps && <div class="field">
				<label class="unseen" for="scope">{t('ask.free')}</label>
				<select id="scope" value={all ? 'all' : 'one'} onChange={e => setAll(e.currentTarget.value == 'all')}>
					{request.canRemember && <option value="one">{event ? t('ask.free.sign', { what: lower(kindName(event.kind)) }) : t(call.method.endsWith('encrypt') ? 'ask.free.encrypt' : call.method.endsWith('decrypt') ? 'ask.free.decrypt' : 'ask.free.key')}</option>}
					{request.canAll && <option value="all">{t('ask.free.all')}</option>}
				</select>
				{all && <p class="hint">{t('ask.free.all.hint')}</p>}
				<label class="unseen" for="remember">{t('ask.time')}</label>
				<div class="keep"><button type="button" class={mainKeep ? main : 'btn wide'} disabled={!ready} onClick={() => answer('allow', seconds)}>{t(all ? 'ask.keep-all' : event ? 'ask.keep' : 'ask.allow')}</button><select id="remember" value={seconds} onChange={e => setSeconds(Number(e.currentTarget.value))}>{TIMES.map(([value, text]) => <option value={value} key={value}>{t(text)}</option>)}</select></div>
			</div>}
			{event && !keeps && !compare && !blocked && <p class="hint">{t('ask.always')}</p>}
			<div class="actions">
				{grave && !blocked && <button type="button" class="btn risky wide" disabled={!ready} onClick={() => answer('allow')}>{allow}</button>}
				<button type="button" class={`btn wide${grave ? ' primary' : ''}`} onClick={() => answer('reject')}>{t('ask.reject')}</button>
				{!grave && !blocked && <button type="button" class={mainKeep ? 'btn wide' : main} disabled={!ready} onClick={() => answer('allow')}>{allow}</button>}
			</div>
			{waiting > 1 && <div class="actions spread"><span class="hint">{t('ask.waiting', { n: waiting - 1 })}</span>{request.sameSite > 1 && <button type="button" class="btn sm" onClick={() => answer('stop')}>{t('ask.reject-all')}</button>}</div>}
		</footer>
	</>;
};

const App = ({ view }: { view: PromptView | null }) => {
	const request = view?.request;
	if (!view || !request) return <Top title="nostrcheck keys" />;
	if (view.locked) return <>
		<Asker request={request} />
		<main class="body">
			<div class="tight"><h1>{t('locked.title')}</h1><p class="hint">{t('locked.waiting')}</p></div>
			<Unlock onOpen={() => undefined} />
			<button type="button" class="btn" onClick={() => port.postMessage({ id: request.id, answer: 'reject' })}>{t('ask.reject')}</button>
		</main>
	</>;
	return <Request key={request.id} request={request} waiting={view.waiting} />;
};

const show = (view: PromptView | null): void => {
	if (view) { document.documentElement.lang = setLanguage(view.language); document.title = t('ask.title'); }
	render(<App view={view} />, document.getElementById('app')!);
};
// Before the first paint, or the first message could arrive with nobody listening.
port.onMessage.addListener(show);
show(null);
