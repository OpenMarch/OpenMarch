/**
 * Translated text for the main process: the application menu, native dialogs, window titles
 * and messages main sends for the renderer to show (docs/conventions/localization.md, "Main
 * process"). It reads the renderer's `i18n/*.json` files, bundled into main, and formats with
 * the same ICU formatter as the renderer, so a key reads the same in either process.
 *
 * Main follows the app language the renderer saves with `setLanguage` (the `language`
 * setting). Call `t()` when the text is shown, never at import time, or it keeps the language
 * of the moment it was first read.
 */
import { TolgeeCore, type TranslateParams } from "@tolgee/core";
import { FormatIcu } from "@tolgee/format-icu";
import en from "../../i18n/en.json?raw";
import es from "../../i18n/es.json?raw";
import fr from "../../i18n/fr.json?raw";
import ja from "../../i18n/ja.json?raw";
import ptBR from "../../i18n/pt-BR.json?raw";
import id from "../../i18n/id.json?raw";
import ms from "../../i18n/ms.json?raw";
import fil from "../../i18n/fil.json?raw";
import zhHans from "../../i18n/zh-Hans.json?raw";
import zhHant from "../../i18n/zh-Hant.json?raw";
import th from "../../i18n/th.json?raw";

/** The app's languages; the same codes as `src/utilities/languages.ts`. */
export const MAIN_LANGUAGES = [
    "en",
    "es",
    "fr",
    "pt-BR",
    "id",
    "ms",
    "fil",
    "ja",
    "zh-Hans",
    "zh-Hant",
    "th",
] as const;
export type MainLanguage = (typeof MAIN_LANGUAGES)[number];

const FALLBACK: MainLanguage = "en";

/** Each language's file as text: reading all eleven held up every launch, and main shows one. */
const LANGUAGE_FILES: Record<MainLanguage, string> = {
    en,
    es,
    fr,
    ja,
    "pt-BR": ptBR,
    id,
    ms,
    fil,
    "zh-Hans": zhHans,
    "zh-Hant": zhHant,
    th,
};

const tolgee = TolgeeCore().use(FormatIcu()).init({
    language: FALLBACK,
    fallbackLanguage: FALLBACK,
});

const loaded = new Set<MainLanguage>();

/** Reads a language's file the first time text is shown in it, before that text. */
function load(language: MainLanguage) {
    if (loaded.has(language)) return;
    tolgee.addStaticData({ [language]: JSON.parse(LANGUAGE_FILES[language]) });
    loaded.add(language);
}

let current: MainLanguage = FALLBACK;
const listeners = new Set<(language: MainLanguage) => void>();

/** A saved language setting as one of the app's languages; anything else is English. */
export function toMainLanguage(value: unknown): MainLanguage {
    return MAIN_LANGUAGES.find((code) => code === value) ?? FALLBACK;
}

/** The language main shows text in. */
export const getMainLanguage = (): MainLanguage => current;

/**
 * Switches main to the saved `language` setting (an unknown value means English) and tells
 * the listeners, which rebuild what they show. Returns whether the language changed.
 */
export function setMainLanguage(value: unknown): boolean {
    const next = toMainLanguage(value);
    if (next === current) return false;
    current = next;
    for (const listener of listeners) listener(next);
    return true;
}

/** Runs `listener` after every language change. Returns the unsubscribe function. */
export function onMainLanguageChange(
    listener: (language: MainLanguage) => void,
): () => void {
    listeners.add(listener);
    return () => listeners.delete(listener);
}

/**
 * The text for `key` in main's language, with ICU `{arguments}` filled from `params`. A key
 * the language lacks falls back to English, and a key English lacks shows the key itself
 * (`pnpm check:i18n` keeps that from shipping).
 */
export function t(
    key: string,
    params?: TranslateParams<string | number>,
): string {
    load(FALLBACK);
    load(current);
    return tolgee.t({ key, params, language: current });
}
