/* eslint-disable no-console -- a command-line tool: it says what it runs */
/**
 * Runs the tests a change needs, not the whole app's:
 *
 *   pnpm test:changed                 since main, with what isn't committed yet
 *   pnpm test:changed --base HEAD     only what isn't committed yet
 *   pnpm test:changed --list          says what it would run, and runs nothing
 *   pnpm test:changed --unit          no browser scenarios (or --browser: only those)
 *   pnpm test:changed --touch         the browser scenarios on a touch screen too
 *
 * Unit tests are the ones that import what changed. Browser scenarios are the ones that used it when
 * they were last recorded (`pnpm --dir apps/desktop run test:changed:record`), the ones written
 * along with an earlier change to it, and a few that go through everything. CI still runs all of
 * both on every pull request.
 */
import { execFileSync, spawn } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import {
    ACTIONS_FILE,
    TEXT_FILE,
    changedActions,
    changedTexts,
    pickTests,
    scenariosWrittenWith,
    type Change,
    type Pick,
} from "./pick";
import type { ScenarioUse } from "./recorded";

const DESKTOP = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../..",
);
const REPO = path.resolve(DESKTOP, "../..");
const HERE = "apps/desktop/";
const SCENARIOS = "e2e/browser/tests";
const USE_FILE = path.join(DESKTOP, "scripts/test-changed/scenarioUse.json");
const BUILD_PACKAGES = ["turbo", "run", "build", "--filter=./packages/*"];
const FLAGS = ["--list", "--unit", "--browser", "--touch"];

function options(argv: readonly string[]) {
    const args = argv.filter((arg) => arg !== "--");
    const at = args.indexOf("--base");
    const base = at >= 0 ? args[at + 1] : "origin/main";
    const flags = args.filter((_, i) => at < 0 || (i !== at && i !== at + 1));
    const unknown = flags.find((flag) => !FLAGS.includes(flag));
    if (unknown || !base)
        throw new Error(
            unknown
                ? `Unknown option ${unknown}. Options: --base <ref>, ${FLAGS.join(", ")}`
                : "--base needs a branch or commit",
        );
    const has = (flag: string) => flags.includes(flag);
    return {
        base,
        list: has("--list"),
        touch: has("--touch"),
        unit: has("--unit") || !has("--browser"),
        browser: has("--browser") || !has("--unit"),
    };
}

const git = (...args: string[]) =>
    execFileSync("git", args, {
        cwd: REPO,
        encoding: "utf8",
        maxBuffer: 1 << 28,
        stdio: ["ignore", "pipe", "pipe"],
    });

const lines = (text: string) => text.split("\0").filter(Boolean);

/** `file` of apps/desktop as `commit` has it; empty when it has none */
function at(commit: string, file: string): string {
    try {
        return git("show", `${commit}:${HERE}${file}`);
    } catch {
        return "";
    }
}

function changeSince(ref: string): Change {
    const base = git("merge-base", ref, "HEAD").trim();
    // No renames: a file moved is one gone and one new
    const all = [
        ...new Set([
            ...lines(git("diff", "--name-only", "--no-renames", "-z", base)),
            ...lines(git("ls-files", "--others", "--exclude-standard", "-z")),
        ]),
    ];
    const files = all
        .filter((file) => file.startsWith(HERE))
        .map((file) => file.slice(HERE.length));
    const read = (file: string) =>
        fs.existsSync(path.join(DESKTOP, file))
            ? fs.readFileSync(path.join(DESKTOP, file), "utf8")
            : "";
    return {
        files,
        elsewhere: all.filter((file) => !file.startsWith(HERE)),
        deleted: new Set(
            files.filter((file) => !fs.existsSync(path.join(DESKTOP, file))),
        ),
        ...(files.includes(TEXT_FILE) && {
            texts: changedTexts(
                JSON.parse(at(base, TEXT_FILE) || "{}"),
                JSON.parse(read(TEXT_FILE) || "{}"),
            ),
        }),
        ...(files.includes(ACTIONS_FILE) && {
            actions: changedActions(at(base, ACTIONS_FILE), read(ACTIONS_FILE)),
        }),
    };
}

/** The files of each commit that changed a browser scenario, from apps/desktop */
function commitsWithScenarios(): string[][] {
    return git(
        ...["log", "--no-merges", "--no-renames", "--full-diff"],
        ...["--name-only", "--format=%x00", "--", `${HERE}${SCENARIOS}`],
    )
        .split("\0")
        .map((commit) =>
            commit
                .split("\n")
                .filter((file) => file.startsWith(HERE))
                .map((file) => file.slice(HERE.length)),
        );
}

/** The text of every file `folders` have that `wanted` takes, by path from apps/desktop */
function readAll(
    folders: readonly string[],
    wanted: RegExp,
): Map<string, string> {
    const found = new Map<string, string>();
    for (const folder of folders)
        for (const entry of fs.readdirSync(path.join(DESKTOP, folder), {
            recursive: true,
            encoding: "utf8",
        })) {
            const file = `${folder}/${entry.split(path.sep).join("/")}`;
            if (wanted.test(file))
                found.set(
                    file,
                    fs.readFileSync(path.join(DESKTOP, file), "utf8"),
                );
        }
    return found;
}

/** Runs `pnpm …args` here; the exit code. Quiet: what it says is shown only when it fails */
function run(
    args: string[],
    { quiet = false, cwd = DESKTOP, env = {} } = {},
): Promise<number> {
    return new Promise((resolve) => {
        const child = spawn("pnpm", args, {
            cwd,
            env: { ...process.env, ...env },
            stdio: [
                "ignore",
                quiet ? "pipe" : "inherit",
                quiet ? "pipe" : "inherit",
            ],
            // pnpm is a .cmd file on Windows
            shell: process.platform === "win32",
        });
        const said: Buffer[] = [];
        child.stdout?.on("data", (data: Buffer) => said.push(data));
        child.stderr?.on("data", (data: Buffer) => said.push(data));
        child.on("error", (error) => {
            console.error(error.message);
            resolve(1);
        });
        child.on("close", (code) => {
            if (code !== 0) process.stderr.write(Buffer.concat(said));
            resolve(code ?? 1);
        });
    });
}

const some = (names: readonly string[], most = 12) =>
    names.length > most
        ? `${names.slice(0, most).join(", ")} and ${names.length - most} more`
        : names.join(", ");

/** Says which tests `pick` has, why, and what isn't run here */
function sayWhatRuns(
    change: Change,
    pick: Pick,
    scenarioCount: number,
    { base, unit, browser }: ReturnType<typeof options>,
) {
    console.log(
        `${change.files.length} files of the app changed since ${base}.`,
    );
    for (const line of pick.why) console.log(line);
    if (unit)
        console.log(
            pick.unit === "all"
                ? "Unit tests: all of them."
                : `Unit tests: those that import ${pick.unit.length} files.`,
        );
    if (browser)
        console.log(
            pick.scenarios === "all"
                ? `Browser scenarios: all ${scenarioCount}.`
                : `Browser scenarios: ${pick.scenarios.length} of ${scenarioCount}. ${some(pick.scenarios)}`,
        );
    const others = change.elsewhere.filter((file) => !/\.mdx?$/.test(file));
    if (others.length > 0)
        console.log(
            `Not covered here: ${others.length} files outside apps/desktop (docs/conventions/verification.md).`,
        );
    if (change.files.some((file) => file.startsWith("electron/")))
        console.log(
            "The packaged app's own tests aren't run here: pnpm run build:electron, then pnpm run e2e.",
        );
}

/** Says how each step went; the exit code */
function report(results: ReadonlyMap<string, number>): number {
    console.log("");
    for (const [name, code] of results)
        console.log(`${code === 0 ? "passed" : "FAILED"}  ${name}`);
    if (results.size === 0) console.log("Nothing here needs a test.");
    return [...results.values()].some((code) => code !== 0) ? 1 : 0;
}

async function main(): Promise<number> {
    const asked = options(process.argv.slice(2));
    const { base, list, touch, unit, browser } = asked;
    const change = changeSince(base);
    const scenarios = new Map(
        [...readAll([SCENARIOS], /\.spec\.mts$/)].map(([file, text]) => [
            path.posix.basename(file, ".spec.mts"),
            text,
        ]),
    );
    const use = JSON.parse(fs.readFileSync(USE_FILE, "utf8")) as ScenarioUse;
    const pick = pickTests(change, {
        sources: readAll(
            ["src", "electron", "web", "view3d-web", "scripts"],
            /\.tsx?$/,
        ),
        scenarios,
        use,
        writtenWith: scenariosWrittenWith(commitsWithScenarios()),
    });

    sayWhatRuns(change, pick, scenarios.size, asked);
    if (list) return 0;

    const runsUnit = unit && pick.unit.length > 0;
    const runsBrowser = browser && pick.scenarios.length > 0;

    const results = new Map<string, number>();
    const step = async (
        name: string,
        args: string[],
        how?: Parameters<typeof run>[1],
    ) => {
        const code = await run(args, how);
        results.set(name, code);
        return code;
    };
    // The app uses the shared packages as built. Nothing to do when they are, about a second
    if (
        (runsUnit || runsBrowser) &&
        (await step("Shared packages", BUILD_PACKAGES, {
            quiet: true,
            cwd: REPO,
        })) !== 0
    )
        return report(results);
    if (pick.texts) await step("Translations", ["run", "check:i18n"]);
    const units = () =>
        step(
            "Unit tests",
            pick.unit === "all"
                ? ["exec", "vitest", "run", "--silent"]
                : [
                      "exec",
                      "vitest",
                      "related",
                      "--run",
                      "--silent",
                      "--passWithNoTests",
                      ...pick.unit,
                  ],
            // Undo and redo tests are skipped without it
            { env: { VITEST_ENABLE_HISTORY: "true" } },
        );
    const [, built] = await Promise.all([
        runsUnit ? units() : 0,
        runsBrowser
            ? step("Browser build", ["run", "build:browser"], { quiet: true })
            : 0,
    ]);
    if (runsBrowser && built === 0)
        await step("Browser scenarios", [
            "exec",
            "playwright",
            "test",
            "--project=browser",
            ...(touch ? ["--project=browser-touch"] : []),
            "--workers=4",
            ...(pick.scenarios === "all"
                ? []
                : // Whole names: "props" isn't "hidden-props"
                  pick.scenarios.map((name) => `/${name}\\.spec\\.mts$`)),
        ]);

    return report(results);
}

main().then(
    (code) => process.exit(code),
    (error: unknown) => {
        console.error(error instanceof Error ? error.message : error);
        process.exit(1);
    },
);
