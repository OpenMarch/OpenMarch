// @vitest-environment node
import fs from "fs";
import { createRequire } from "module";
import { describe, expect, it } from "vitest";
import {
    safeValidateOpenMarchData,
    validateOpenMarchData,
    type OpenMarchShowData,
} from "@openmarch/schema";
import { fitShowForUpload } from "../upload-fallback";

const exampleNamed = (name: string): OpenMarchShowData => {
    const require = createRequire(import.meta.url);
    const file = require.resolve(`@openmarch/schema/examples/${name}.om`);
    return validateOpenMarchData(JSON.parse(fs.readFileSync(file, "utf8")));
};

/** The schema package's own example: 3 performers, 4 props, facing and visible tracks */
const example = () => exampleNamed("props");

/**
 * A trimmed OpenMarch export: 7 performers with exact paths on every page, 4 props, the last
 * page (6) starting on beat 41 while its walk ends on beat 49
 */
const exported = () => exampleNamed("openmarch-export");
const LAST_WALK_END = 49 * 480;

const names = {
    props: new Map([
        ["1", "Tarp"],
        ["2", "Platform"],
        ["3", "Backdrop"],
        ["4", "Marimba"],
    ]),
    performers: new Map([
        ["1", "B1"],
        ["2", "T1"],
        ["3", "M1"],
    ]),
};

/** A deep copy to break */
const copy = (show: OpenMarchShowData) =>
    JSON.parse(JSON.stringify(show)) as OpenMarchShowData & {
        [k: string]: unknown;
    };

const arcPath = {
    v: 1,
    from: [0, 0],
    shapes: [{ kind: "arc", to: [8, 0], bend: 0.5 }],
    keys: [
        { tick: 0, u: 0 },
        { tick: 960, u: 1 },
    ],
};

describe("fitShowForUpload", () => {
    it("keeps a valid show as it is", () => {
        const show = example();
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([]);
        expect(fit.show).toEqual(show);
    });

    it("leaves out only a prop that breaks a rule, and names it", () => {
        const show = copy(example());
        // PR-2: a ring point outside its box
        (show.props!.items[1]!.rings[0]!.points as number[][])[0] = [0.9, 0];
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([
            { kind: "prop", id: "2", name: "Platform", removed: true },
        ]);
        expect(fit.show.props!.items.map((p) => p.id)).toEqual(["1", "3", "4"]);
        // Its coordinates go with it; everything else stays
        expect(fit.show.props!.coordinates.some((c) => c.propId === "2")).toBe(
            false,
        );
        expect(fit.show.facing).toEqual(example().facing);
        expect(fit.show.visible).toEqual(example().visible);
        expect(safeValidateOpenMarchData(fit.show).success).toBe(true);
    });

    it("leaves out only a prop's broken track, keeping the prop", () => {
        const show = copy(example());
        const prop = show.props!.items[0]! as { facing?: unknown };
        // TR-3: an ease that starts before the show
        prop.facing = [{ tick: 100, easeTicks: 500, degrees: 90 }];
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([
            { kind: "prop", id: "1", name: "Tarp" },
        ]);
        expect(fit.show.props!.items[0]!.facing).toBeUndefined();
        expect(fit.show.props!.items).toHaveLength(4);
    });

    it("leaves out only a performer's broken track", () => {
        const show = copy(example());
        (show.facing![1]!.keys as unknown[]).push({
            tick: 0,
            easeTicks: 0,
            degrees: 10,
        });
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([
            { kind: "performer", id: "2", name: "T1" },
        ]);
        expect(fit.show.facing!.map((f) => f.marcherId)).toEqual(["1"]);
    });

    it("leaves out every exact path of a performer one of whose paths breaks a rule", () => {
        const show = copy(example());
        show.exactPaths = [
            { marcherId: "1", startTick: 0, endTick: 960, path: arcPath },
            // EP-P2: the end isn't the start plus the path's length
            { marcherId: "3", startTick: 0, endTick: 900, path: arcPath },
            { marcherId: "3", startTick: 960, endTick: 1920, path: arcPath },
        ] as OpenMarchShowData["exactPaths"];
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([
            { kind: "performer", id: "3", name: "M1" },
        ]);
        expect(fit.show.exactPaths!.map((e) => e.marcherId)).toEqual(["1"]);
    });

    it("names a prop whose broken exact path was left out, keeping the prop", () => {
        const show = copy(example());
        const path = show.props!.exactPaths![0]!;
        // EP-P2: the end isn't the start plus the path's length
        path.endTick = path.startTick - 10;
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([
            { kind: "prop", id: "2", name: "Platform" },
        ]);
        expect(fit.partLeftOut).toBe(false);
        expect(fit.show.props!.items).toHaveLength(4);
        expect(fit.show.props!.exactPaths ?? []).toEqual([]);
    });

    it("says a prop won't show when it lost a place it needs", () => {
        const show = copy(example());
        // PR-3: the marimba has no place on the last page
        show.props!.coordinates = show.props!.coordinates.filter(
            (c) => !(c.propId === "4" && c.pageId === "3"),
        );
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([
            { kind: "prop", id: "4", name: "Marimba", removed: true },
        ]);
    });

    it("warns without names when what was left out can't be told", () => {
        const show = copy(example()) as unknown as Record<string, unknown>;
        show.props = { ...(show.props as object), items: "x" };
        const fit = fitShowForUpload(
            show as unknown as OpenMarchShowData,
            names,
        );
        expect(fit.simplified).toEqual([]);
        expect(fit.partLeftOut).toBe(true);
        expect(fit.show.props).toBeUndefined();
        expect(fit.show.facing).toEqual(example().facing);
    });

    it("says nothing about a path for a prop the show doesn't have (PR-4)", () => {
        const show = copy(example());
        show.props!.exactPaths![0]!.marcherId = "99";
        const fit = fitShowForUpload(show, names);
        expect(fit.simplified).toEqual([]);
        expect(fit.partLeftOut).toBe(false);
        expect(fit.show.props!.items).toHaveLength(4);
    });

    it("keeps valid props, Facing and Visible when only exact paths are broken", () => {
        for (const broken of [
            // An entry with no performer's id
            (show: Record<string, unknown>) => {
                (show.exactPaths as { marcherId: unknown }[])[0]!.marcherId = 5;
            },
            // Not a list
            (show: Record<string, unknown>) => {
                show.exactPaths = {};
            },
        ]) {
            const show = copy(exported()) as unknown as Record<string, unknown>;
            broken(show);
            const fit = fitShowForUpload(
                show as unknown as OpenMarchShowData,
                names,
            );
            expect(fit.show.props).toEqual(exported().props);
            expect(fit.show.facing).toEqual(exported().facing);
            expect(fit.show.visible).toEqual(exported().visible);
            expect(fit.partLeftOut).toBe(true);
            expect(fit.simplified.every((p) => p.kind === "performer")).toBe(
                true,
            );
        }
    });

    it("walks a performer whose paths were left out into the last set in the last page's counts", () => {
        const show = copy(exported());
        // Performer 1's walk into page 2 breaks EP-P2: all of their paths are left out
        const broken = show.exactPaths!.find(
            (e) => e.marcherId === "1" && e.startTick === 480,
        )!;
        broken.endTick += 10;
        const fit = fitShowForUpload(show, names, LAST_WALK_END);
        expect(fit.simplified).toEqual([
            { kind: "performer", id: "1", name: "B1" },
        ]);
        const paths = fit.show.exactPaths!.filter((e) => e.marcherId === "1");
        const spot = (page: string) => {
            const c = fit.show.coordinates.find(
                (c) => c.marcherId === "1" && c.pageId === page,
            )!;
            return [c.xSteps, c.ySteps];
        };
        expect(paths).toEqual([
            {
                marcherId: "1",
                startTick: 41 * 480,
                endTick: LAST_WALK_END,
                path: {
                    v: 1,
                    from: spot("5"),
                    shapes: [{ kind: "points", points: [spot("6")] }],
                    keys: [
                        { tick: 0, u: 0 },
                        { tick: 8 * 480, u: 1 },
                    ],
                },
            },
        ]);
        // Without the last walk's end, the reader's straight line is all there is
        const plain = fitShowForUpload(copy(show), names);
        expect(plain.show.exactPaths!.some((e) => e.marcherId === "1")).toBe(
            false,
        );
    });

    it("still refuses a show whose older parts break a rule", () => {
        const show = copy(example());
        (show.coordinates[0] as { xSteps: unknown }).xSteps = "left";
        expect(() => fitShowForUpload(show, names)).toThrow(
            /schema validation failed/,
        );
    });
});
