/** Picks the tests a change needs (`pnpm test:changed`), from the files it touches. Pure. */
import { posix } from "node:path";
import type { ScenarioUse } from "./recorded";

/**
 * Scenarios run with every change that needs any. What all scenarios go through (opening a show,
 * drawing it, an edit saved and undone, a page added, playing) a few of them check as well as all.
 */
export const ALWAYS = [
    "boot",
    "existing-show",
    "move-marchers",
    "navigation",
    "pages",
    "playback",
    "undo-then-act",
] as const;

/** Unit tests that read or bundle the source files themselves, so no import leads to them */
export const SOURCE_READERS = [
    "electron/database/__test__/fileVersionOpen.test.ts",
    "electron/main/__test__/mainBundle.test.ts",
    "electron/main/__test__/runtimeDependencies.test.ts",
    "src/db-functions/__test__/noTolgee.test.ts",
    "src/field/__test__/fieldChunk.test.ts",
    "src/styles/__test__/textSymbols.test.ts",
    "src/view3d/__test__/fileNameCase.test.ts",
    "src/view3d/sync/__test__/protocol.test.ts",
] as const;

/** What every unit test runs on without importing it (vitest.setup.ts and the test helpers) */
const UNDER_UNIT_TESTS = [
    ".env",
    "electron/database/migrations/",
    "package.json",
    "src/__mocks__/",
    "src/global/database/sqlProxyQueue.ts",
    "src/global/database/sqlReadBatch.ts",
    "src/global/singletons/Tolgee.ts",
    "src/test/",
    "tsconfig",
    "vite.modelImport",
    "vitest.",
] as const;

/** What scenarios run on besides the app's window: no recording says which use what of it */
const UNDER_SCENARIOS = [
    ".env.production",
    "e2e/browser/",
    "electron/database/",
    "electron/main/gpu.ts",
    "electron/main/view3dSql.ts",
    "electron/preload/",
    "index.html",
    "package.json",
    "playwright.config.ts",
    "vite.browser.config.mts",
    "vite.modelImport.mjs",
    "web/protocol.ts",
] as const;

/** The app's words: most of the app imports it, so what counts is which of its texts changed */
export const TEXT_FILE = "i18n/en.json";
/** The list of shortcuts: likewise, what counts is which actions changed */
export const ACTIONS_FILE = "src/shortcuts/definitions.ts";

const isTest = (file: string) =>
    /(^|\/)__tests?__\/|\.test\.[cm]?tsx?$/.test(file);
const isWords = (file: string) => /\.(mdx?|txt)$/.test(file);
const isScenario = (file: string) =>
    /^e2e\/browser\/tests\/[^/]+\.spec\.mts$/.test(file);
const nameOf = (scenario: string) =>
    scenario.replace(/^.*\//, "").replace(/\.spec\.mts$/, "");

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

type Json = { readonly [key: string]: Json | string };

/** Every text of a translation file, by its dotted key */
export function textsOf(json: Json, prefix = ""): Map<string, string> {
    const texts = new Map<string, string>();
    for (const [key, value] of Object.entries(json)) {
        const at = prefix ? `${prefix}.${key}` : key;
        if (typeof value === "string") texts.set(at, value);
        else for (const [k, v] of textsOf(value, at)) texts.set(k, v);
    }
    return texts;
}

/** The texts added, changed or gone, by key, with what each said before */
export function changedTexts(
    before: Json,
    after: Json,
): Map<string, string | undefined> {
    const [was, is] = [textsOf(before), textsOf(after)];
    return new Map(
        [...new Set([...was.keys(), ...is.keys()])]
            .filter((key) => was.get(key) !== is.get(key))
            .map((key) => [key, was.get(key)]),
    );
}

const ACTION = /^ {4}(\w+): \{$[\s\S]*?^ {4}\},?$\n?/gm;

/** The list of shortcuts `source`: its actions by id, as written, and the rest of its code */
function splitActions(source: string) {
    const start = source.search(/^const STATIC_ACTIONS = \{$/m);
    const length = source.slice(start).search(/^\} satisfies /m);
    if (start < 0 || length < 0) return null;
    const actions = new Map<string, string>();
    const between = source
        .slice(start, start + length)
        .replace(ACTION, (written, id: string) => {
            actions.set(id, written);
            return "";
        })
        // Comments between actions aren't code
        .replace(/^\s*\/\/.*$/gm, "")
        .replace(/\s+/g, " ");
    return {
        actions,
        rest: source.slice(0, start) + between + source.slice(start + length),
    };
}

/** The actions of the list of shortcuts `source`, by id, as written */
export const actionsOf = (source: string): ReadonlyMap<string, string> =>
    splitActions(source)?.actions ?? new Map();

/**
 * The actions added, changed or gone in the list of shortcuts, as written before and now; `null`
 * when anything outside the actions themselves changed, which may touch all of them
 */
export function changedActions(
    before: string,
    after: string,
): Map<string, string> | null {
    const [was, is] = [splitActions(before), splitActions(after)];
    if (!was || !is || was.rest !== is.rest) return null;
    const [old, now] = [was.actions, is.actions];
    return new Map(
        [...new Set([...old.keys(), ...now.keys()])]
            .filter((id) => old.get(id) !== now.get(id))
            .map((id) => [id, `${old.get(id) ?? ""}${now.get(id) ?? ""}`]),
    );
}

/**
 * The files among `sources` that show one of the texts `keys`. A key put together as the app runs
 * is found by its longest start that is written out: "ripple.ways." for `ripple.ways.${way}`.
 */
export function usersOfTexts(
    keys: Iterable<string>,
    sources: ReadonlyMap<string, string>,
): Set<string> {
    const users = new Set<string>();
    for (const key of keys) {
        const parts = key.split(".");
        const tries = [
            new RegExp(`["'\`]${escaped(key)}["'\`]`),
            ...parts
                .slice(1)
                .map(
                    (_, i) =>
                        new RegExp(
                            `["'\`]${escaped(parts.slice(0, parts.length - 1 - i).join("."))}\\.["'\`$]`,
                        ),
                ),
        ];
        for (const written of tries) {
            const found = [...sources].filter(([, text]) => written.test(text));
            for (const [file] of found) users.add(file);
            if (found.length > 0) break;
        }
    }
    return users;
}

/** The files among `sources` that name one of the actions `ids` */
export function usersOfActions(
    ids: Iterable<string>,
    sources: ReadonlyMap<string, string>,
): Set<string> {
    const names = [...ids];
    if (names.length === 0) return new Set();
    const named = new RegExp(`\\b(${names.join("|")})\\b`);
    return new Set(
        [...sources].filter(([, text]) => named.test(text)).map(([f]) => f),
    );
}

// cspell:ignore Backquote
/** What scenarios press for the keys the list of shortcuts names by where they are */
const PRESSED: Readonly<Record<string, string>> = {
    Backquote: "`",
    Backslash: "\\",
    BracketLeft: "[",
    BracketRight: "]",
    Comma: ",",
    Equal: "=",
    Minus: "-",
    Period: ".",
    Quote: "'",
    Semicolon: ";",
    Slash: "/",
    Space: " ",
};

/** The scenarios that press a key one of the actions `written` has, or had */
export function scenariosPressing(
    written: Iterable<string>,
    scenarios: ReadonlyMap<string, string>,
): string[] {
    const keys = new Set<string>();
    for (const action of written) {
        // Up to the next property: a binding may differ on the web
        const [, bindings = ""] =
            action.match(
                /^ {8}defaultBindings:([\s\S]*?)(?=^ {8}\w|^ {4}\})/m,
            ) ?? [];
        for (const [, binding] of bindings.matchAll(/"([^"]+)"/g)) {
            // Which name the modifiers have in a scenario varies; the key itself doesn't
            const key = binding!.split("+").pop() || "+";
            keys.add(key);
            const plain = PRESSED[key] ?? key.match(/^(?:Key|Digit)(.)$/)?.[1];
            if (plain) keys.add(plain);
        }
    }
    if (keys.size === 0) return [];
    const pressed = new RegExp(
        `press\\([^)]*["'\`+](${[...keys].map(escaped).join("|")})["'\`]`,
        "i",
    );
    return [...scenarios]
        .filter(([, text]) => pressed.test(text))
        .map(([name]) => name);
}

/** What a scenario looks for on the screen: every string it has, and the patterns it gives a call */
const STRING = /"((?:[^"\\\n]|\\.)+)"|'((?:[^'\\\n]|\\.)+)'/g;
const PATTERN = /[(:,]\s*\/((?:[^/\\\n]|\\.)+)\/([a-z]*)(?=[\s,)}.])/g;

/** Whether the scenario `text` looks for something that says `said`, or part of it */
export function looksFor(text: string, said: string): boolean {
    // "Clear Page {page}" is looked for as "Clear Page 1"
    const fixed = said.split(/\{[^{}]*(?:\{[^{}]*\}[^{}]*)*\}/);
    const filled =
        fixed.length > 1 && fixed.some((words) => words.trim().length > 3)
            ? new RegExp(`^${fixed.map(escaped).join(".+")}$`, "s")
            : null;
    const whole = new RegExp(`(^|\\W)${escaped(said)}(\\W|$)`);
    for (const [, double, single] of text.matchAll(STRING)) {
        const part = double ?? single!;
        if (part === said || (part.length > 3 && said.includes(part)))
            return true;
        // A label may be the text with more around it
        if (said.length > 3 && whole.test(part)) return true;
        if (filled?.test(part)) return true;
    }
    for (const [, pattern, flags] of text.matchAll(PATTERN))
        try {
            const looked = new RegExp(pattern!, flags);
            // One that takes anything says nothing
            if (looked.test(said) && !looked.test("")) return true;
        } catch {
            // Not a pattern after all
        }
    return false;
}

const FOLDERS: Readonly<Record<string, string>> = {
    "@/": "src/",
    "@om-electron/": "electron/",
};
const IMPORTED = /\b(?:from|import|URL|mock)\s*\(?\s*["']([^"'\n]+)["']/g;

/** The path from apps/desktop, without an extension, that `file` means by `written`; null for a library */
function importedPath(file: string, written: string): string | null {
    const [plain] = written.split("?");
    const alias = Object.keys(FOLDERS).find((at) => plain!.startsWith(at));
    if (!alias && !plain!.startsWith(".")) return null;
    const whole = alias
        ? FOLDERS[alias] + plain!.slice(alias.length)
        : posix.join(posix.dirname(file), plain!);
    return bare(whole);
}

/** `file` as an import may name it */
const bare = (file: string) =>
    file.replace(/\.[cm]?[jt]sx?$/, "").replace(/\/index$/, "");

/** The files that import each file of `sources`, by the file's `bare` path */
export function importers(
    sources: ReadonlyMap<string, string>,
): Map<string, string[]> {
    const found = new Map<string, string[]>();
    for (const [file, text] of sources)
        for (const [, written] of text.matchAll(IMPORTED)) {
            const path = importedPath(file, written!);
            if (path) found.set(path, [...(found.get(path) ?? []), file]);
        }
    return found;
}

/** Whether all `text` does is pass on what other files export: what a scenario runs is in those */
const onlyPassesOn = (text: string) =>
    text
        .replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "")
        .replace(/export (type )?(\*( as \w+)?|\{[^}]*\}) from "[^"]+";?/g, "")
        .trim() === "";

/**
 * The scenarios that use `file`. One that wasn't recorded (a new file, or only types and values) is
 * used where the files that import it are.
 */
export function scenariosUsing(
    file: string,
    use: ScenarioUse,
    importedBy: ReadonlyMap<string, readonly string[]>,
): Set<string> {
    const found = new Set<string>();
    const seen = new Set([file]);
    const queue = [file];
    for (let next = queue.pop(); next; next = queue.pop()) {
        const recorded = use.files[next];
        if (recorded) {
            for (const name of recorded) found.add(name);
            continue;
        }
        for (const importer of importedBy.get(bare(next)) ?? [])
            if (!isTest(importer) && !seen.has(importer)) {
                seen.add(importer);
                queue.push(importer);
            }
    }
    return found;
}

/** Whether `file` can change what a unit test does with nothing saying which */
const reachesUnitTestsUnseen = (file: string) =>
    UNDER_UNIT_TESTS.some((path) => file.startsWith(path)) ||
    // Tests read models, data and pictures from disk, or through helpers that do
    (/^(src|electron|web|view3d-web)\//.test(file) &&
        !isCode(file) &&
        !isStyle(file));

/** Whether both belong to one of the tools in scripts/, whose tests find their files by folder */
const isFromScript = (test: string, file: string) =>
    test.split("/")[0] === "scripts" &&
    test.split("/")[1] === file.split("/")[1] &&
    file.startsWith("scripts/");

const isStyle = (file: string) => file.endsWith(".css");
const isCode = (file: string) => /\.[cm]?[jt]sx?$/.test(file);

export interface Change {
    /** Files changed, from apps/desktop */
    readonly files: readonly string[];
    /** Files changed elsewhere in the repository, from its root */
    readonly elsewhere: readonly string[];
    /** Those of `files` that are gone */
    readonly deleted: ReadonlySet<string>;
    /** What changed in the app's texts, when they did (`changedTexts`) */
    readonly texts?: ReadonlyMap<string, string | undefined>;
    /** The shortcut actions changed, when they did (`changedActions`) */
    readonly actions?: ReadonlyMap<string, string> | null;
}

const MANY = 5;

/**
 * The scenarios changed along with each file, from the files of each commit that changed any. A
 * commit that changed more than a few scenarios changed them all for some other reason.
 */
export function scenariosWrittenWith(
    commits: Iterable<readonly string[]>,
): Map<string, Set<string>> {
    const found = new Map<string, Set<string>>();
    for (const files of commits) {
        const names = files.filter(isScenario).map(nameOf);
        if (names.length > MANY) continue;
        for (const file of files) {
            if (!file.startsWith("src/") || isTest(file)) continue;
            const of = found.get(file) ?? new Set<string>();
            found.set(file, of);
            for (const name of names) of.add(name);
        }
    }
    return found;
}

/** The app as it is now, by path from apps/desktop, and its scenarios by name */
export interface App {
    readonly sources: ReadonlyMap<string, string>;
    readonly scenarios: ReadonlyMap<string, string>;
    readonly use: ScenarioUse;
    /** Scenarios changed along with a file before (`scenariosWrittenWith`) */
    readonly writtenWith: ReadonlyMap<string, ReadonlySet<string>>;
}

export interface Pick {
    /** Unit tests: all of them, or those that import any of these files */
    readonly unit: "all" | readonly string[];
    /** Browser scenarios: all of them, or these */
    readonly scenarios: "all" | readonly string[];
    /** Why all of something runs */
    readonly why: readonly string[];
    /** Whether the translation check is needed */
    readonly texts: boolean;
}

/** Changed files outside the app that every test of it stands on */
const underTheApp = (file: string) =>
    !isWords(file) &&
    !isTest(file) &&
    (file.startsWith("packages/") ||
        /^(package\.json|pnpm-lock\.yaml|pnpm-workspace\.yaml)$/.test(file));

/** The files that use only the part of `change`'s texts and shortcuts that changed */
function usersOf(change: Change, sources: App["sources"]): Set<string> {
    const actions = new Set(change.actions?.keys());
    const users = new Set<string>();
    if (change.texts) {
        const keys = [...change.texts.keys()];
        for (const file of usersOfTexts(keys, sources)) users.add(file);
        // An action's name is shown wherever the action is
        for (const [id, written] of actionsOf(sources.get(ACTIONS_FILE) ?? ""))
            if (keys.some((key) => written.includes(`"${key}"`)))
                actions.add(id);
    }
    for (const file of usersOfActions(actions, sources)) users.add(file);
    users.delete(ACTIONS_FILE);
    return users;
}

function pickUnit(
    change: Change,
    direct: readonly string[],
    sources: App["sources"],
): Set<string> {
    const unit = usersOf(change, sources);
    const importedBy = importers(sources);
    for (const file of direct) {
        if (file.startsWith("e2e/")) continue;
        if (isCode(file) && !change.deleted.has(file)) unit.add(file);
        // What still imports a file that is gone no longer works
        if (change.deleted.has(file))
            for (const importer of importedBy.get(bare(file)) ?? [])
                unit.add(importer);
        // Tests read these from disk, by name
        if (!isCode(file))
            for (const [test, text] of sources)
                if (
                    isTest(test) &&
                    (text.includes(posix.basename(file)) ||
                        isFromScript(test, file))
                )
                    unit.add(test);
    }
    if (change.files.includes(ACTIONS_FILE))
        for (const file of sources.keys())
            if (file.startsWith("src/shortcuts/__test__/")) unit.add(file);
    if (change.files.some((file) => /^(src|electron)\//.test(file)))
        for (const file of SOURCE_READERS) unit.add(file);
    return unit;
}

function pickScenarios(
    change: Change,
    direct: readonly string[],
    { sources, scenarios, use, writtenWith }: App,
): Set<string> {
    const picked = new Set<string>();
    const importedBy = importers(sources);
    for (const file of direct) {
        if (isScenario(file)) picked.add(nameOf(file));
        else if (file.startsWith("src/") && !isTest(file)) {
            for (const name of ALWAYS) picked.add(name);
            for (const name of writtenWith.get(file) ?? []) picked.add(name);
            if (onlyPassesOn(sources.get(file) ?? "x")) continue;
            for (const name of scenariosUsing(file, use, importedBy))
                picked.add(name);
        }
    }
    // Scenarios press buttons by what they say, and shortcuts by their keys
    for (const said of change.texts?.values() ?? [])
        for (const [name, text] of scenarios)
            if (said && looksFor(text, said)) picked.add(name);
    for (const name of scenariosPressing(
        change.actions?.values() ?? [],
        scenarios,
    ))
        picked.add(name);
    // One written since the recording may use anything
    if (picked.size > 0)
        for (const name of scenarios.keys())
            if (!use.scenarios.includes(name)) picked.add(name);
    return new Set([...picked].filter((name) => scenarios.has(name)));
}

/** The tests `change` needs of `app` */
export function pickTests(change: Change, app: App): Pick {
    const files = change.files.filter((file) => !isWords(file));
    const under = change.elsewhere.filter(underTheApp);
    const direct = files.filter(
        (file) =>
            !(file === TEXT_FILE && change.texts) &&
            !(file === ACTIONS_FILE && change.actions),
    );
    const everyUnit = [...under, ...direct.filter(reachesUnitTestsUnseen)][0];
    const everyScenario = [
        ...under,
        ...direct.filter(
            (file) =>
                !isScenario(file) &&
                !isTest(file) &&
                !file.startsWith("e2e/browser/render/") &&
                UNDER_SCENARIOS.some((path) => file.startsWith(path)),
        ),
    ][0];
    return {
        unit: everyUnit
            ? "all"
            : [...pickUnit(change, direct, app.sources)].sort(),
        scenarios: everyScenario
            ? "all"
            : [...pickScenarios(change, direct, app)].sort(),
        why: [
            ...(everyUnit ? [`Every unit test, as ${everyUnit} changed.`] : []),
            ...(everyScenario
                ? [`Every browser scenario, as ${everyScenario} changed.`]
                : []),
        ],
        texts: files.some((file) => /^i18n(-meta)?\//.test(file)),
    };
}
