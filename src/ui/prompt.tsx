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

/** What to do the next time the site asks for the same. */
type Next = 'ask' | 'one' | 'all';

const Asker = ({ request, grave }: { request: PromptRequest; grave?: boolean }) => <Band color={request.color} grave={grave} name={request.as} picture={request.picture} origin={request.origin} text={t('ask.as', { name: request.as })} hint={shortNpub(request.pubkey)} />;

const graveTitle = (kind: number, { before, after, removed }: Extract<Compare, { state: 'ready' }>['diff']): string => kind == 3 ? after ? t('grave.follows.some', { n: removed }) : t('grave.follows.all') : after || !before || kind == 0 ? '' : t('grave.empty');

const CopyEvent = ({ text }: { text: string }) => {
	const [said, setSaid] = useState('');
	const copy = async (): Promise<void> => {
		try { await navigator.clipboard.writeText(text); setSaid(t('copied')); } catch { setSaid(t('not-copied')); }
		setTimeout(() => setSaid(''), 2000);
	};
	return <button type="button" class="btn sm start" onClick={copy}><span role="status">{said || t('ask.copy')}</span></button>;
};

const Request = ({ request, waiting }: { request: PromptRequest; waiting: number }) => {
	const { id, origin, call, compare, otherKey, from, names } = request;
	const [full, setFull] = useState(false);
	const [seconds, setSeconds] = useState((call.method.endsWith('decrypt') ? 7 : 30) * 86400);
	const blocked = otherKey || !!compare && compare.state != 'ready';
	const keeps = (request.canRemember || request.canAll) && !blocked;
	// To see the public key, going on allowing it is what is usual.
	const [next, setNext] = useState<Next>(call.method != 'getPublicKey' && call.method != 'getRelays' ? 'ask' : request.canRemember ? 'one' : request.canAll ? 'all' : 'ask');
	const [ready, setReady] = useState(false);
	const heading = useRef<HTMLHeadingElement>(null);
	useEffect(() => { heading.current?.focus(); }, []);
	useEffect(() => {
		setReady(false);
		const timer = setTimeout(() => setReady(true), PAUSE);
		return () => clearTimeout(timer);
	// The line about what waits moves the answers when it comes or goes, so the pause begins again.
	// And so does the button that starts, or stops, saying that it is remembered.
	// The names come a moment later and can take another line.
	}, [compare?.state, waiting > 1, next == 'ask', JSON.stringify(names)]);

	const { title, hint, facts, body, warnings } = useMemo(() => describe(call, origin, Math.floor(Date.now() / 1000), names), [id, JSON.stringify(names)]);
	const url = new URL(origin);
	const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
	const event = call.method == 'signEvent' ? call.event : null;
	const answer = (how: string): void => port.postMessage({ id, answer: how, seconds: how == 'allow' && keep ? seconds : 0, all: how == 'allow' && keep && next == 'all' });
	const diff = compare?.state == 'ready' ? compare.diff : null;
	const grave = !!event && !!diff && isGrave(event.kind, diff);
	const keep = keeps && next != 'ask';
	const allow = t(event ? grave ? 'ask.sign-anyway' : keep ? 'ask.sign-keep' : 'ask.sign-once' : keep ? 'ask.allow-keep' : keeps ? 'ask.allow-once' : 'ask.allow');
	const nexts: [Next, string][] = [['ask', t('ask.every')]];
	if (request.canRemember) nexts.push(['one', event ? t('ask.free.sign', { what: lower(kindName(event.kind)) }) : t(call.method.endsWith('encrypt') ? 'ask.free.encrypt' : call.method.endsWith('decrypt') ? 'ask.free.decrypt' : 'ask.free.key')]);
	if (request.canAll) nexts.push(['all', t('ask.free.all')]);
	const main = `btn key c${request.color || 0} wide`;
	return <>
		<Asker request={request} grave={grave} />
		<main class="body">
			<div class="tight"><h1 ref={heading} tabIndex={-1}>{grave && graveTitle(event.kind, diff) || title}</h1>{hint && <p class="hint">{hint}</p>}</div>
			{grave && diff.removed > 0 && event.kind != 0 && <div class="numbers"><p aria-label={t('grave.numbers', { before: diff.before, after: diff.after })}><span>{number(diff.before)}</span><i aria-hidden="true" /><span>{number(diff.after)}</span></p><p class="hint">{t(event.kind == 3 ? 'grave.people' : 'grave.entries')}</p></div>}
			{url.protocol != 'https:' && !isLocal && <div class="note"><p>{t('ask.insecure')}</p></div>}
			{otherKey && <div class="note danger"><p>{t('ask.other-key', { other: shortNpub(call.method == 'signEvent' ? call.pubkey : '') })}</p></div>}
			{from && <div class="note"><p>{t('ask.switch', { name: request.as, from })}</p></div>}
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
			{event && full && <CopyEvent text={JSON.stringify({ ...event, pubkey: request.pubkey }, null, 2)} />}
			{event && full && <Long text={plain(JSON.stringify({ ...event, pubkey: request.pubkey }, null, 2), Infinity)} step={100000} code />}
		</main>
		<footer class="foot">
			{keeps && <fieldset class="choices next">
				<legend>{t('ask.free')}</legend>
				{nexts.map(([value, text]) => <label class="check" key={value}><input type="radio" name="next" checked={next == value} onChange={() => setNext(value)} /><span>{text}{value == 'all' && next == 'all' && <span class="hint">{t('ask.free.all.hint')}</span>}</span></label>)}
				{keep && <><label class="unseen" for="remember">{t('ask.time')}</label><select id="remember" value={seconds} onChange={e => setSeconds(Number(e.currentTarget.value))}>{TIMES.map(([value, text]) => <option value={value} key={value}>{t(text)}</option>)}</select></>}
			</fieldset>}
			{event && !keeps && !compare && !blocked && <p class="hint">{t('ask.always')}</p>}
			<div class="actions">
				{grave && !blocked && <button type="button" class="btn risky wide" disabled={!ready} onClick={() => answer('allow')}>{allow}</button>}
				<button type="button" class={`btn wide${grave ? ' primary' : ''}`} onClick={() => answer('reject')}>{t('ask.reject')}</button>
				{!grave && !blocked && <button type="button" class={main} disabled={!ready} onClick={() => answer('allow')}>{allow}</button>}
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
