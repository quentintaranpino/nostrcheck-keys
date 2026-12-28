import { useEffect, useState } from 'preact/hooks';
import { kindName } from '../shared/kinds';
import { typedUrl } from '../shared/lists';
import type { Grant, KeyInfo, Settings } from '../shared/types';
import { Problem, call, useTask } from './parts';

const what = (grant: Grant): string => grant.what == 'key' ? 'Sees your public key' : grant.what == 'encrypt' ? 'Encrypts messages' : `Signs ${kindName(Number(grant.what.slice(5))).toLowerCase()}`;
const until = (seconds: number): string => new Date(seconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

const SitesTab = ({ keys }: { keys: KeyInfo[] }) => {
	const [grants, setGrants] = useState<Grant[] | null>(null);
	const { error, run } = useTask();
	const load = async (): Promise<void> => { setGrants(await call<Grant[]>('sites')); };
	useEffect(() => { run(load); }, []);
	const revoke = (input: Record<string, unknown>): Promise<void> => run(async () => { await call('sites.revoke', input); await load(); });
	const origins = [...new Set(grants?.map(g => g.origin))].sort();
	return <>
		<div class="tight"><h1>Sites</h1><p class="hint">What each site may do without asking. Profiles, lists, sign ins and reading private messages are asked every time.</p></div>
		<Problem text={error} />
		{grants && !origins.length && <p>No site has a permission now.</p>}
		{origins.map(origin => <section class="tight" key={origin}>
			<div class="row flush"><h2 class="grow mono">{origin.replace(/^https:\/\//, '')}</h2><button type="button" class="btn sm risky" aria-label={`Forget ${origin}`} onClick={() => revoke({ origin })}>Forget</button></div>
			<ul>{grants!.filter(g => g.origin == origin).map(grant => <li class="row" key={`${grant.pubkey} ${grant.what}`}>
				<div class="grow"><span>{what(grant)}</span><span class="hint">{keys.find(k => k.pubkey == grant.pubkey)?.name}, until {until(grant.expires)}</span></div>
				<button type="button" class="btn sm" aria-label={`Take back ${what(grant).toLowerCase()} from ${origin}`} onClick={() => revoke({ origin, pubkey: grant.pubkey, what: grant.what })}>Take back</button>
			</li>)}</ul>
		</section>)}
	</>;
};

const TIMES: [number, string][] = [[5, '5 minutes'], [15, '15 minutes'], [30, '30 minutes'], [60, 'One hour'], [240, 'Four hours']];

const SettingsPage = ({ settings, reload }: { settings: Settings; reload: () => Promise<void> }) => {
	const [lockMinutes, setLockMinutes] = useState(settings.lockMinutes);
	const [text, setText] = useState(settings.relays.join('\n'));
	const [said, setSaid] = useState('');
	const { busy, error, run } = useTask();
	const save = (event: Event): void => {
		event.preventDefault();
		setSaid('');
		run(async () => {
			const lines = text.split(/\s+/).filter(Boolean);
			const relays = lines.map(line => typedUrl(line, 'wss'));
			const wrong = relays.indexOf('');
			if (wrong >= 0) throw new Error(`${lines[wrong]} is not a relay address.`);
			await call('settings', { lockMinutes, relays });
			await reload();
			setSaid('Settings saved.');
		});
	};
	return <form class="stack" onSubmit={save}>
		<h1>Settings</h1>
		<div class="field"><label for="lock">Lock after this time without use</label><select id="lock" value={lockMinutes} onChange={event => setLockMinutes(Number(event.currentTarget.value))}>{TIMES.map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select></div>
		<div class="field"><label for="relays">Starting relays, one per line</label><textarea id="relays" rows={5} spellcheck={false} value={text} onInput={event => setText(event.currentTarget.value)} /><p class="hint">Where to look for your profile and lists first. Changing them publishes nothing.</p></div>
		<Problem text={error} />
		<div role="status">{said && <div class="note done"><p>{said}</p></div>}</div>
		<button class="btn primary" disabled={busy}>Save</button>
	</form>;
};

export { SettingsPage, SitesTab };
