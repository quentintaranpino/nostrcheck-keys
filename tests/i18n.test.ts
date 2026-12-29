import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, describe, expect, test } from 'vitest';
import { describe as describeCall } from '../src/shared/describe';
import { LANGUAGES, lower, pieces, setLanguage, t, type Key, type Message } from '../src/shared/i18n';

const forms = (message: Message): Record<string, string> => typeof message == 'string' ? { other: message } : message as Record<string, string>;
const holes = (text: string): string[] => [...new Set([...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]))].sort();
const english = LANGUAGES.en[1];
const others = Object.entries(LANGUAGES).filter(([id]) => id != 'en');

afterEach(() => { setLanguage('en'); });

describe.each(others)('%s', (_, [, words]) => {
	test('has every text and no other', () => { expect(Object.keys(words).sort()).toEqual(Object.keys(english).sort()); });
	test('asks for the same values', () => {
		for (const key of Object.keys(english) as Key[]) for (const text of Object.values(forms(words[key]))) {
			// One of something can be written without its number.
			expect(holes(text).filter(name => !holes(forms(english[key]).other).includes(name)), key).toEqual([]);
			expect(text.trim(), key).not.toBe('');
		}
		for (const key of Object.keys(english) as Key[]) expect(holes(forms(words[key]).other), key).toEqual(holes(forms(english[key]).other));
	});
	test('counts where English counts', () => { for (const key of Object.keys(english) as Key[]) expect(typeof words[key], key).toBe(typeof english[key]); });
	test('has no long dash', () => { for (const message of Object.values(words)) for (const text of Object.values(forms(message))) expect(text).not.toMatch(/[—–]/); });
});

test('the chosen one, or the first of the browser that is here', () => {
	expect(setLanguage('ca', ['es-ES'])).toBe('ca');
	expect(setLanguage('', ['nl', 'es-419', 'ca'])).toBe('es');
	expect(setLanguage('', ['pt-BR'])).toBe('pt');
	expect(setLanguage('', ['nl'])).toBe('en');
	expect(setLanguage('constructor', [])).toBe('en');
});

test('numbers and plurals as each one writes them', () => {
	setLanguage('en');
	expect([t('relays-n', { n: 1 }), t('relays-n', { n: 1200 })]).toEqual(['1 relay', '1,200 relays']);
	setLanguage('es');
	expect(t('relays-n', { n: 12000 })).toBe('12.000 relays');
	setLanguage('ja');
	expect(t('relays-n', { n: 1 })).toBe('リレー1件');
});

test('German keeps the capital letter of its nouns inside a sentence', () => {
	setLanguage('de');
	expect(t('ask.free.sign', { what: lower(t('name.1')) })).toBe('Nicht mehr fragen bei Notizen');
	setLanguage('es');
	expect(lower('Notas')).toBe('notas');
});

test('a value that looks like a text with holes goes in as it is', () => {
	expect(t('site.knows', { name: '{host} $& <b>' })).toBe('You are {host} $& <b> here');
	expect(pieces('keys.kept.hint').filter((_, i) => i % 2)).toEqual(['file']);
});

test('a request is told in the language, and a site never knows it', async () => {
	setLanguage('es');
	const say = describeCall({ method: 'signEvent', event: { kind: 1, content: 'x', tags: [], created_at: 1 } } as never, 'https://a.example', 1);
	expect(say.title).toBe(forms(LANGUAGES.es[1]['title.1']).other);
	const { checkCall } = await import('../src/shared/validate');
	expect(checkCall('nope', [], 1)).toEqual({ error: 'Unknown method' });
});

test('the browser finds the name of each language', () => {
	expect(readdirSync('static/_locales').sort()).toEqual(Object.keys(LANGUAGES).sort());
	for (const id of Object.keys(LANGUAGES)) {
		const { message } = JSON.parse(readFileSync(`static/_locales/${id}/messages.json`, 'utf8')).description;
		expect(message.length).toBeGreaterThan(20);
		expect(message.length).toBeLessThanOrEqual(132);
	}
});
