// @vitest-environment node
import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it } from "vitest";
import {
    ALWAYS,
    SOURCE_READERS,
    actionsOf,
    changedActions,
    changedTexts,
    looksFor,
    pickTests,
    scenariosPressing,
    scenariosWrittenWith,
    usersOfTexts,
    type App,
    type Change,
} from "../pick";
import { functionsUsed, scenarioUse } from "../recorded";

const DESKTOP = path.resolve(__dirname, "../../..");
const ACTIONS = "src/shortcuts/definitions.ts";
const TEXTS = "i18n/en.json";

const list = (actions: string, before = "") => `${before}
const STATIC_ACTIONS = {
${actions}} satisfies Record<string, Action>;
`;
const ripple = (key: string) => `    ripple: {
        labelKey: "actions.ripple",
        defaultBindings: ["${key}"],
    },
`;
const mirror = `    mirror: {
        labelKey: "actions.mirror",
        defaultBindings: ["Mod+M"],
    },
`;

const app: App = {
    sources: new Map([
        ["src/ripple/box.ts", "export const box = 1;"],
        [
            "src/ripple/Ripple.tsx",
            `import { box } from "./box"; t("ripple.go")`,
        ],
        ["src/ripple/__test__/box.test.ts", `import { box } from "../box"`],
        ["src/field/Field.tsx", `import "@/ripple/Ripple"; act("ripple")`],
        ["src/media/Music.tsx", `t("music.add"); t(\`music.\${kind}.name\`)`],
        [ACTIONS, list(ripple("W") + mirror)],
    ]),
    scenarios: new Map([
        ...ALWAYS.map((name) => [name, ""] as const),
        ["ripple", `page.keyboard.press("w")`],
        ["music", `getByRole("button", { name: "Add music" })`],
        ["mirror", `page.keyboard.press("ControlOrMeta+m")`],
    ]),
    use: {
        scenarios: [...ALWAYS, "ripple", "music", "mirror"],
        files: {
            "src/ripple/Ripple.tsx": ["ripple"],
            "src/media/Music.tsx": ["music"],
            "src/field/Field.tsx": [],
        },
    },
    writtenWith: new Map(),
};

const pick = (change: Partial<Change>, of: App = app) =>
    pickTests({ files: [], elsewhere: [], deleted: new Set(), ...change }, of);
const sorted = (...names: string[]) => [...ALWAYS, ...names].sort();

describe("the browser scenarios a change needs", () => {
    it("are those that used the file, and the few always run", () => {
        expect(pick({ files: ["src/ripple/Ripple.tsx"] }).scenarios).toEqual(
            sorted("ripple"),
        );
    });

    it("are only the few always run for code every scenario goes through", () => {
        expect(pick({ files: ["src/field/Field.tsx"] }).scenarios).toEqual(
            sorted(),
        );
    });

    it("are its importers' for a file the recording doesn't have", () => {
        expect(pick({ files: ["src/ripple/box.ts"] }).scenarios).toEqual(
            sorted("ripple"),
        );
    });

    it("include those changed along with the file before", () => {
        const spec = (name: string) => `e2e/browser/tests/${name}.spec.mts`;
        const writtenWith = scenariosWrittenWith([
            ["src/field/Field.tsx", spec("mirror")],
            ["src/field/Field.tsx", ..."abcdef".split("").map(spec)],
        ]);
        expect([...writtenWith.get("src/field/Field.tsx")!]).toEqual([
            "mirror",
        ]);
        const files = ["src/field/Field.tsx"];
        expect(pick({ files }, { ...app, writtenWith }).scenarios).toEqual(
            sorted("mirror"),
        );
    });

    it("add nothing for a file that only passes on others' exports", () => {
        const index = "src/ripple/index.ts";
        const sources = new Map([
            ...app.sources,
            [index, `// Ripple\nexport * from "./box";`],
            ["src/media/Music.tsx", `import { box } from "@/ripple"`],
        ] as const);
        expect(pick({ files: [index] }, { ...app, sources }).scenarios).toEqual(
            sorted(),
        );
        // What it passes on is still used where it is imported
        expect(
            pick({ files: ["src/ripple/box.ts"] }, { ...app, sources })
                .scenarios,
        ).toEqual(sorted("music", "ripple"));
    });

    it("include one written since the recording", () => {
        const scenarios = new Map([...app.scenarios, ["new", ""]]);
        const files = ["src/media/Music.tsx"];
        expect(pick({ files }, { ...app, scenarios }).scenarios).toEqual(
            sorted("music", "new"),
        );
    });

    it("are just the scenario that changed when nothing else did", () => {
        const files = ["e2e/browser/tests/music.spec.mts"];
        expect(pick({ files }).scenarios).toEqual(["music"]);
        expect(
            pick({ files: ["e2e/browser/tests/gone.spec.mts"] }).scenarios,
        ).toEqual([]);
    });

    it.each([
        "e2e/browser/app.mts",
        "electron/database/migrations/0001.sql",
        "vite.browser.config.mts",
    ])("are all of them when %s changes", (file) => {
        const picked = pick({ files: [file] });
        expect(picked.scenarios).toBe("all");
        expect(picked.why.join()).toContain(file);
    });

    it("are none for the main process, a unit test or a guide page", () => {
        const files = [
            "electron/main/index.ts",
            "src/ripple/__test__/box.test.ts",
            "e2e/browser/README.md",
        ];
        expect(pick({ files }).scenarios).toEqual([]);
    });
});

describe("the unit tests a change needs", () => {
    it("are those that import the files, and those that read every file", () => {
        expect(pick({ files: ["src/ripple/box.ts"] }).unit).toEqual(
            ["src/ripple/box.ts", ...SOURCE_READERS].sort(),
        );
    });

    it("leave out a file that is gone", () => {
        const files = ["src/ripple/old.ts"];
        expect(pick({ files, deleted: new Set(files) }).unit).not.toContain(
            files[0],
        );
    });

    it.each(["packages/core/src/index.ts", "pnpm-lock.yaml"])(
        "are all of them, with every scenario, when %s changes",
        (file) => {
            const picked = pick({ elsewhere: [file] });
            expect([picked.unit, picked.scenarios]).toEqual(["all", "all"]);
        },
    );

    it("aren't touched by words outside the app", () => {
        const picked = pick({
            elsewhere: ["packages/core/README.md", "docs/timeline/ui.md"],
        });
        expect([picked.unit, picked.scenarios]).toEqual([[], []]);
    });
});

describe("unit tests no import leads to", () => {
    const sources = new Map([
        ...app.sources,
        ["src/a/__test__/look.test.ts", `readFileSync("../Palette.css")`],
        ["src/a/__test__/old.test.ts", `import { old } from "../old"`],
    ] as const);
    const unit = (change: Partial<Change>) =>
        pick(change, { ...app, sources }).unit;

    it("are those that name a style or translation they read", () => {
        expect(unit({ files: ["src/a/Palette.css"] })).toContain(
            "src/a/__test__/look.test.ts",
        );
    });

    it("are its own tool's for a data file in scripts", () => {
        const test = "scripts/pack/lib/__test__/smoke.test.ts";
        const of = { ...app, sources: new Map([...sources, [test, ""]]) };
        const files = ["scripts/pack/example/look.json"];
        expect(pick({ files }, of).unit).toEqual([test]);
    });

    it("are those that import a file that is gone", () => {
        const files = ["src/a/old.ts"];
        expect(unit({ files, deleted: new Set(files) })).toContain(
            "src/a/__test__/old.test.ts",
        );
    });

    it.each([
        "src/view3d/assets/body.glb",
        "src/test/base.tsx",
        "src/__mocks__/electron.ts",
        "electron/database/migrations/0001.sql",
    ])("are all of them when %s changes", (file) => {
        expect(unit({ files: [file] })).toBe("all");
    });
});

describe("the app's texts", () => {
    it("reach what shows the changed one, and scenarios that say it", () => {
        const texts = changedTexts(
            { music: { add: "Add music" }, ripple: { go: "Ripple" } },
            { music: { add: "Add a song" }, ripple: { go: "Ripple" } },
        );
        expect([...texts]).toEqual([["music.add", "Add music"]]);
        const picked = pick({ files: [TEXTS], texts });
        expect(picked.unit).toEqual(["src/media/Music.tsx"]);
        expect(picked.scenarios).toEqual(["music"]);
        expect(picked.texts).toBe(true);
    });

    it("are looked for by a part, a pattern or a short name", () => {
        expect(looksFor(`getByText(/^X: /)`, "X: {value}")).toBe(true);
        expect(
            looksFor(`getByText("undecodable")`, "An undecodable file"),
        ).toBe(true);
        expect(looksFor(`{ name: "Clear Page 1" }`, "Clear Page {page}")).toBe(
            true,
        );
        expect(looksFor(`{ name: "Clear all" }`, "Clear Page {page}")).toBe(
            false,
        );
        expect(looksFor(`{ name: "Box" }`, "Box")).toBe(true);
        expect(looksFor(`{ name: "Box tool" }`, "Box")).toBe(false);
        expect(looksFor(`getByText(/.*/)`, "Box")).toBe(false);
    });

    it("are found by the start of a key put together as the app runs", () => {
        expect([...usersOfTexts(["music.mp3.name"], app.sources)]).toEqual([
            "src/media/Music.tsx",
        ]);
    });
});

describe("the list of shortcuts", () => {
    it("reaches what uses the changed action, and scenarios that press its key", () => {
        const actions = changedActions(
            list(ripple("W") + mirror),
            list(ripple("R") + mirror),
        );
        expect([...actions!.keys()]).toEqual(["ripple"]);
        const picked = pick({ files: [ACTIONS], actions });
        expect(picked.unit).toContain("src/field/Field.tsx");
        expect(picked.unit).not.toContain(ACTIONS);
        expect(picked.scenarios).toEqual(["ripple"]);
    });

    it("counts as any file when more than its actions changed", () => {
        const [was, is] = [list(mirror), list(mirror, "const a = 1;")];
        expect(changedActions(was, is)).toBeNull();
        expect(pick({ files: [ACTIONS], actions: null }).unit).toContain(
            ACTIONS,
        );
    });

    it("finds a key pressed with a modifier, whatever it's called", () => {
        expect(scenariosPressing([mirror], app.scenarios)).toEqual(["mirror"]);
    });

    it("finds a key named by where it is, and one that differs on the web", () => {
        const action = `    save: {
        labelKey: "actions.save",
        defaultBindings: isWeb ? [] : ["$mod+Slash"],
    },
`;
        const scenarios = new Map([["save", `keyboard.press("Control+/")`]]);
        expect(scenariosPressing([action], scenarios)).toEqual(["save"]);
    });

    it("can still be read", () => {
        const source = fs.readFileSync(path.join(DESKTOP, ACTIONS), "utf8");
        expect(actionsOf(source).size).toBeGreaterThan(50);
        expect(changedActions(source, source)).toEqual(new Map());
    });
});

describe("a recording", () => {
    const all = "abcdefghij".split("");
    /** `scenarioUse` of functions, each used by the scenarios named by the letters it has */
    const useOf = (functions: Record<string, string>) => {
        const places = Object.keys(functions);
        const recordings = all.map((scenario) => ({
            scenario,
            ran: {
                "app.js": places.flatMap((place, i) =>
                    functions[place]!.includes(scenario) ? [i] : [],
                ),
            },
        }));
        const { files } = scenarioUse(
            functionsUsed(recordings, (_, offset) => places[offset] ?? null),
        );
        return Object.fromEntries(
            Object.entries(files).map(([file, of]) => [file, of.join("")]),
        );
    };

    it("says which scenarios use what few use of a file", () => {
        expect(
            useOf({
                "src/field.ts:1": "abcdefghij",
                "src/field.ts:8": "abcd",
                "src/field.ts:20": "h",
                "src/field.ts:31": "bh",
            }),
        ).toEqual({ "src/field.ts": "bh" });
    });

    it("says which use a file's least used function when no few do", () => {
        expect(
            useOf({ "src/panel.ts:1": "abcdefg", "src/panel.ts:9": "bcd" }),
        ).toEqual({ "src/panel.ts": "bcd" });
    });

    it("says none for a file most scenarios go through", () => {
        expect(useOf({ "src/app.ts:1": "abcdefg" })).toEqual({
            "src/app.ts": "",
        });
    });
});

it("names only tests that are there", () => {
    for (const name of ALWAYS)
        expect(
            fs.existsSync(
                path.join(DESKTOP, `e2e/browser/tests/${name}.spec.mts`),
            ),
            name,
        ).toBe(true);
    for (const file of SOURCE_READERS)
        expect(fs.existsSync(path.join(DESKTOP, file)), file).toBe(true);
});
