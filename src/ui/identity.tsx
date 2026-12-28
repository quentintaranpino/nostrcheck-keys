import { useEffect, useState } from 'preact/hooks';
import { count } from '../shared/text';
import type { AddressState, Identity, KeyInfo } from '../shared/types';
import { Avatar, Problem, call, useTask } from './parts';

const ADDRESS: Record<AddressState, [string, string]> = {
	yes: ['ok', 'Points to this key'],
	no: ['bad', 'Does not point to this key'],
	unknown: ['warn', 'Its domain did not answer'],
};

const CopyButton = ({ text, label }: { text: string; label: string }) => {
	const [said, setSaid] = useState('');
	const copy = async (): Promise<void> => {
		try { await navigator.clipboard.writeText(text); setSaid('Copied'); } catch { setSaid('Not copied'); }
		setTimeout(() => setSaid(''), 2000);
	};
	return <button type="button" class="btn sm" aria-label={label} onClick={copy}><span aria-live="polite">{said || 'Copy'}</span></button>;
};

const IdentityTab = ({ active, npub, go }: { active: KeyInfo; npub: string; go: (page: 'keys' | 'lists') => void }) => {
	const [identity, setIdentity] = useState<Identity | null>(null);
	const [address, setAddress] = useState<AddressState | null>(null);
	const { error, run } = useTask();
	useEffect(() => {
		run(async () => {
			const found = await call<Identity>('identity');
			setIdentity(found);
			if (found.address) setAddress(await call<AddressState>('address', { address: found.address }));
		});
	}, []);

	const name = identity?.name || active.name;
	const relays = identity?.relays || [];
	const writes = relays.filter(r => r.write).length;
	const inbox = relays.filter(r => r.inbox).length;
	const servers = identity?.servers || [];
	const missing = identity && !identity.sure ? 'Not enough relays answered to know' : '';
	return <>
		<div class="id">
			<Avatar name={name} picture={identity?.picture} />
			<div>
				<h1>{name}</h1>
				{!identity && !error && <span class="hint" role="status">Reading your profile from your relays…</span>}
				{identity && (identity.address ? <span>{identity.address}</span> : <span class="hint">{identity.versions[0] ? 'No address in your profile' : missing || 'No profile yet'}</span>)}
				{identity?.address && (address ? <span class={`state ${ADDRESS[address][0]}`}>{ADDRESS[address][1]}</span> : <span class="state idle">Asking its domain…</span>)}
			</div>
		</div>
		<div class="row flush"><div class="grow"><span class="hint">Public key</span><span class="mono">{`${npub.slice(0, 20)}…${npub.slice(-10)}`}</span></div><CopyButton text={npub} label="Copy the public key" /></div>
		<Problem text={error} />
		{identity && <div>
			<div class="row">
				<span class="line relay" />
				<div class="grow"><span>{relays.length ? count(relays.length, 'relay') : 'No relay list'}</span><span class="hint">{relays.length ? `${writes} to write, ${inbox} for private messages` : missing || 'Apps don\'t know where to find you'}</span></div>
				{identity.ownAsked > 0 && <span class={`state ${identity.ownAnswered == identity.ownAsked ? 'ok' : 'warn'}`}>{identity.ownAnswered == identity.ownAsked ? (identity.ownAsked == 1 ? 'Answers' : 'All answer') : `${identity.ownAnswered} of ${identity.ownAsked} answer`}</span>}
				<button type="button" class="btn sm" aria-label="Edit relays" onClick={() => go('lists')}>Edit</button>
			</div>
			<div class="row">
				<span class="line files" />
				<div class="grow"><span>{servers.length ? count(servers.length, 'file server') : 'No file servers'}</span><span class="hint">{servers.length ? `Uploads go to ${servers[0].replace(/^https?:\/\//, '')}` : missing || 'Apps choose where your files go'}</span></div>
				<button type="button" class="btn sm" aria-label="Edit file servers" onClick={() => go('lists')}>Edit</button>
			</div>
		</div>}
		{!active.backedUp && <div class="note"><p>This key has no backup yet. If this browser is lost, so is the key.</p><button type="button" class="btn sm" onClick={() => go('keys')}>Save a copy</button></div>}
	</>;
};

export { CopyButton, IdentityTab };
