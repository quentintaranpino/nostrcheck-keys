/** The language of what the person reads. What a site gets back is always in English, so it can't tell the language. */
import { ca } from '../i18n/ca';
import { de } from '../i18n/de';
import { en, type Key } from '../i18n/en';
import { es } from '../i18n/es';
import { fr } from '../i18n/fr';
import { it } from '../i18n/it';
import { ja } from '../i18n/ja';
import { pt } from '../i18n/pt';

/** One text, or one for each way of counting that the language has. `{name}` is where a value goes. */
type Message = string | { one?: string; other: string; zero?: string; two?: string; few?: string; many?: string };
type Values = Record<string, string | number>;

/** Each one under its own name. Another language is one more line here, and one more file. */
const LANGUAGES = { en: ['English', en], es: ['Español', es], ca: ['Català', ca], de: ['Deutsch', de], fr: ['Français', fr], it: ['Italiano', it], ja: ['日本語', ja], pt: ['Português', pt] } as const satisfies Record<string, readonly [string, Record<Key, Message>]>;
type Language = keyof typeof LANGUAGES;

const isLanguage = (value: unknown): value is Language => typeof value == 'string' && Object.hasOwn(LANGUAGES, value);

let language: Language = 'en';

/** The chosen one, or the first of the browser that is here. */
const setLanguage = (chosen: string, wanted: readonly string[] = globalThis.navigator?.languages || []): Language => {
	language = [chosen, ...wanted.map(tag => tag.toLowerCase().split('-')[0])].find(isLanguage) || 'en';
	return language;
};

/** English dates are written as in Europe, with the day first and 24 hours. */
const locale = (): string => language == 'en' ? 'en-GB' : language;
const number = (value: number): string => value.toLocaleString(locale());
/** To go in the middle of a sentence. German keeps the capital letter of its nouns. */
const lower = (text: string): string => language == 'de' ? text : text.toLocaleLowerCase(locale());

const pick = (key: Key, values: Values): string => {
	const message: Message = LANGUAGES[language][1][key];
	if (typeof message == 'string') return message;
	return message[new Intl.PluralRules(locale()).select(Number(values.n))] ?? message.other;
};

const HOLE = /\{(\w+)\}/;

/** The text in pieces, with the name of each value in the odd places. */
const pieces = (key: Key, values: Values = {}): string[] => pick(key, values).split(HOLE);

/** Values go in once and as they are. One that came from outside is never read again as a text with holes. */
const t = (key: Key, values: Values = {}): string => pieces(key, values).map((piece, i) => {
	if (!(i % 2)) return piece;
	const value = values[piece] ?? '';
	return typeof value == 'number' ? number(value) : value;
}).join('');

const hasText = (key: string): key is Key => Object.hasOwn(en, key);

export type { Key, Language, Message };
export { LANGUAGES, hasText, isLanguage, locale, lower, number, pieces, setLanguage, t };
