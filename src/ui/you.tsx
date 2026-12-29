import { useEffect, useState } from 'preact/hooks';
import { t, type Key } from '../shared/i18n';
import type { AddressState, AppState, Identity, KeyInfo } from '../shared/types';
import { PublicKey } from './keys';
import { Avatar, Banner, Problem, call, hostOf, useTask } from './parts';

const ADDRESS: Record<AddressState, [string, Key]> = {
	yes: ['ok', 'you.address.yes'],
	no: ['bad', 'you.address.no'],
	unknown: ['warn', 'you.address.unknown'],
};

/** The key in use, as others see it, and the other ones. */
const YouTab = ({ state, active, reload, go }: { state: AppState; active: KeyInfo; reload: () => Promise<void>; go: (page: 'keys' | 'save' | 'relays' | 'servers') => void }) => {
	const [identity, setIdentity] = useState<Identity | null>(state.seen?.identity || null);
	const [address, setAddress] = useState<AddressState | null>(state.seen?.address || null);
	const { error, run } = useTask();
	const use = useTask();
	const others = state.keys.filter(key => key.pubkey != active.pubkey);
	useEffect(() => {
		run(async () => {
			const before = state.seen;
			const found = await call<Identity>('identity');
			if (!found.sure && before?.identity.sure) return;
			if (found.address != before?.identity.address) setAddress(null);
			setIdentity(found);
			if (found.address) setAddress(await call<AddressState>('address', { address: found.address }));
		});
	}, []);

	const name = identity?.name || active.name;
	const waiting = !identity && !error;
	const relays = identity?.relays || [];
	const writes = relays.filter(r => r.write).length;
	const inbox = relays.filter(r => r.inbox).length;
	const servers = identity?.servers || [];
	const missing = identity && !identity.sure ? t('you.not-enough') : '';
	return <>
		<div class="card">
			<Banner picture={active.banner} color={active.color} />
			<div class="over-banner"><Avatar name={name} picture={active.picture} color={active.color} /><button type="button" class="btn sm" onClick={() => go('keys')}>{t('you.manage')}</button></div>
			<div class="id">
				<h1>{name}</h1>
				{waiting && <><span class="sk line" /><span class="sk line wide" /><span class="unseen" role="status">{t('you.reading')}</span></>}
				{identity && (identity.address ? <p class="address"><span>{identity.address}</span>{address ? <span class={`state ${ADDRESS[address][0]}`}>{t(ADDRESS[address][1])}</span> : <span class="state idle">{t('you.address.asking')}</span>}</p> : <p class="hint">{identity.versions[0] ? t('you.no-address') : missing || t('you.no-profile')}</p>)}
				{identity?.about && <p class="about" dir="auto">{identity.about}</p>}
			</div>
		</div>
		<PublicKey pubkey={active.pubkey} />
		<Problem text={error} />
		{waiting && <div aria-hidden="true">{[0, 1].map(n => <div class="row" key={n}><div class="grow"><span class="sk line short" /><span class="sk line" /></div><span class="sk block" /></div>)}</div>}
		{identity && <div>
			<div class="row">
				<div class="grow"><span>{relays.length ? t('relays-n', { n: relays.length }) : t('you.no-relays')}</span><span class="hint">{relays.length ? t('you.relays', { write: writes, inbox }) : missing || t('you.no-relays.hint')}</span></div>
				{identity.ownAsked > 0 && <span class={`state ${identity.ownAnswered == identity.ownAsked ? 'ok' : 'warn'}`}>{identity.ownAnswered == identity.ownAsked ? t(identity.ownAsked == 1 ? 'you.answers' : 'you.all-answer') : t('you.some-answer', { n: identity.ownAnswered, all: identity.ownAsked })}</span>}
				<button type="button" class="btn sm" aria-label={t('you.edit-relays')} onClick={() => go('relays')}>{t('edit')}</button>
			</div>
			<div class="row">
				<div class="grow"><span>{servers.length ? t('servers-n', { n: servers.length }) : t('you.no-servers')}</span><span class="hint">{servers.length ? t('you.servers', { host: hostOf(servers[0]) }) : missing || t('you.no-servers.hint')}</span></div>
				<button type="button" class="btn sm" aria-label={t('you.edit-servers')} onClick={() => go('servers')}>{t('edit')}</button>
			</div>
		</div>}
		<div class="row"><div class="grow"><span>{t('you.private-key')}</span><span class={active.backedUp ? 'hint' : 'state warn'}>{t(active.backedUp ? 'you.saved' : 'you.not-saved')}</span></div><button type="button" class="btn sm" onClick={() => go('save')}>{t('you.save')}</button></div>
		{others.length > 0 && <section>
			<h2 class="small">{t('you.others')}</h2>
			<ul>{others.map(key => <li class="row" key={key.pubkey}>
				<Avatar name={key.name} picture={key.picture} color={key.color} small />
				<span class="grow">{key.name}</span>
				<button type="button" class="btn sm" aria-label={t('you.use-named', { name: key.name })} onClick={() => use.run(async () => { await call('key.use', { pubkey: key.pubkey }); await reload(); })}>{t('you.use')}</button>
			</li>)}</ul>
			<Problem text={use.error} />
			<p class="hint">{t('you.use.hint')}</p>
		</section>}
	</>;
};

export { YouTab };
