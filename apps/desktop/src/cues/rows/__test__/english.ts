/**
 * The rows' words in English, for tests: the app's own strings (`i18n/en.json`) through the
 * app's own formatter, so a test reads what a user would.
 */
import tolgee from "@/global/singletons/Tolgee";
import { FAMILIES } from "@/global/classes/Sections";
import { formatAndList, formatList } from "@/utilities/formatList";
import type { RowWords, Translate } from "../words";

/** Loads the English strings. Call in `beforeAll`. */
export const loadEnglish = async () => {
    await tolgee.run();
};

export const t: Translate = (key, params) =>
    tolgee.t(key as never, params as never) as unknown as string;

/** Values by their key, capitalized ("toss" reads "Toss"); the home value as "Flag" */
export const words: RowWords = {
    t,
    value: (what) =>
        what.isDefault
            ? what.value === null
                ? t("cues.rows.usual")
                : "Flag"
            : what.key.charAt(0).toUpperCase() + what.key.slice(1),
    family: (name) => (FAMILIES[name] ? t(FAMILIES[name].tName) : name),
    list: formatAndList,
    series: formatList,
};
