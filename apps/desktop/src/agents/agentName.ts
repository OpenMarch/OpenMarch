// cspell:words usted vous você voce anda kamu awak ikaw kayo
/**
 * An agent's name, as the app shows it (ADR 0022 §2 "Who is calling", Implementation notes). The
 * name is what the client reports about itself: for showing only, it grants nothing.
 */

/** The longest name shown, in characters */
export const AGENT_NAME_MAX = 40;

/**
 * The longest name shown on a request card and its pill, in characters (fork #1654): the card sits
 * above a trusted Approve button, so the agent gets little room to write there.
 */
export const AGENT_CARD_NAME_MAX = 24;

/**
 * Control characters, bidi controls and zero-width characters: they could hide text or reorder
 * what the person reads next to the name.
 */
const HIDDEN = new RegExp(
    "[\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u061c\\u180e\\u200b-\\u200f\\u202a-\\u202e\\u2060-\\u206f\\ufeff\\ufff9-\\ufffb]",
    "gu",
);

/**
 * `raw` trimmed to `AGENT_NAME_MAX` characters, with control, bidi and zero-width characters
 * removed and runs of white space made one space. Null when nothing is left or it isn't a string.
 */
export function cleanAgentName(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const cleaned = raw.replace(HIDDEN, "").replace(/\s+/gu, " ").trim();
    if (cleaned.length === 0) return null;
    const chars = [...cleaned];
    return chars.length <= AGENT_NAME_MAX
        ? cleaned
        : chars.slice(0, AGENT_NAME_MAX).join("").trimEnd();
}

/** `name` cut to `AGENT_CARD_NAME_MAX` characters, ending in "…" when cut */
export function shortAgentName(name: string): string {
    const chars = [...name];
    return chars.length <= AGENT_CARD_NAME_MAX
        ? name
        : `${chars
              .slice(0, AGENT_CARD_NAME_MAX - 1)
              .join("")
              .trimEnd()}…`;
}

/**
 * Names that could pass for the person or the app, compared without case or spaces: "You" in the
 * app's languages, and the app's own name. They show as "An agent" (`isReservedAgentName`).
 */
const RESERVED = new Set(
    [
        "you",
        "yourself",
        "me",
        "openmarch",
        "open march",
        // "You" as the app's languages write it in history lists
        "tú",
        "tu",
        "usted",
        "vous",
        "toi",
        "você",
        "voce",
        "anda",
        "kamu",
        "awak",
        "ikaw",
        "kayo",
        "あなた",
        "自分",
        "你",
        "您",
        "คุณ",
    ].map((name) => normalize(name)),
);

function normalize(name: string): string {
    return name.normalize("NFKC").toLocaleLowerCase("en").replace(/\s+/gu, "");
}

/**
 * Whether `name` could pass for the person or the app ("You", "OpenMarch", or `alsoReserved`, such
 * as the app's own word for "You" in the language it shows now).
 */
export function isReservedAgentName(
    name: string,
    alsoReserved: readonly string[] = [],
): boolean {
    const key = normalize(name);
    return (
        RESERVED.has(key) ||
        alsoReserved.some((reserved) => normalize(reserved) === key)
    );
}
