import { useState } from 'preact/hooks';
import { LANGUAGES, t } from '../shared/i18n';
import { typedUrl } from '../shared/lists';
import { DAYS } from '../shared/log';
import type { Settings } from '../shared/types';
import { Problem, Title, call, useTask } from './parts';

const TIMES = [5, 15, 30, 60, 240];

const SettingsPage = ({ settings, reload, back }: { settings: Settings; reload: () => Promise<void>; back: () => void }) => {
	const [lockMinutes, setLockMinutes] = useState(settings.lockMinutes);
	const [ask, setAsk] = useState(settings.ask);
	const [history, setHistory] = useState(settings.history);
	const [language, setLanguage] = useState(settings.language);
	const [text, setText] = useState(settings.relays.join('\n'));
	const [said, setSaid] = useState(false);
	const { busy, error, run } = useTask();
	const save = (event: Event): void => {
		event.preventDefault();
		setSaid(false);
		run(async () => {
			const lines = text.split(/\s+/).filter(Boolean);
			const relays = lines.map(line => typedUrl(line, 'wss'));
			const wrong = relays.indexOf('');
			if (wrong >= 0) throw new Error(t('error.not-relay', { line: lines[wrong] }));
			await call('settings', { lockMinutes, relays, ask, history, language });
			await reload();
			setSaid(true);
		});
	};
	return <form class="stack" onSubmit={save}>
		<Title text={t('settings')} back={back} />
		<div class="field"><label for="language">{t('settings.language')}</label><select id="language" value={language} onChange={event => setLanguage(event.currentTarget.value)}><option value="">{t('settings.language.auto')}</option>{Object.entries(LANGUAGES).map(([id, [name]]) => <option value={id} key={id} lang={id}>{name}</option>)}</select></div>
		<div class="field"><label for="ask">{t('settings.ask')}</label><select id="ask" value={ask} aria-describedby="ask-hint" onChange={event => setAsk(event.currentTarget.value == 'window' ? 'window' : 'popup')}><option value="popup">{t('settings.ask.popup')}</option><option value="window">{t('settings.ask.window')}</option></select><p class="hint" id="ask-hint">{t('settings.ask.hint')}</p></div>
		<div class="field"><label for="lock">{t('settings.lock')}</label><select id="lock" value={lockMinutes} onChange={event => setLockMinutes(Number(event.currentTarget.value))}>{TIMES.map(value => <option value={value} key={value}>{value < 60 ? t('settings.minutes', { n: value }) : t('settings.hours', { n: value / 60 })}</option>)}</select></div>
		<label class="check"><input type="checkbox" checked={history} onChange={event => setHistory(event.currentTarget.checked)} /><span class="grow"><span>{t('settings.history')}</span><span class="hint">{t('settings.history.hint', { n: DAYS })}</span></span></label>
		<div class="field"><label for="relays">{t('settings.relays')}</label><textarea id="relays" rows={5} spellcheck={false} value={text} onInput={event => setText(event.currentTarget.value)} /><p class="hint">{t('settings.relays.hint')}</p></div>
		<Problem text={error} />
		<div role="status">{said && <div class="note done"><p>{t('settings.saved')}</p></div>}</div>
		<button class="btn primary" disabled={busy}>{t('settings.save')}</button>
	</form>;
};

export { SettingsPage };
