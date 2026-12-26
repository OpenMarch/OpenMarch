import { travelHeadings } from "@openmarch/core";
import { describe, expect, it } from "vitest";
import type { UseQueryResult } from "@tanstack/react-query";
import {
    _combineShowFieldItemsQueries,
    showFieldItemsFrom,
} from "../useShowFieldItems";

type Results = Parameters<typeof _combineShowFieldItemsQueries>[0];

const ok = <T>(data: T) =>
    ({ data, isLoading: false, isError: false }) as UseQueryResult<T>;
const waiting = () =>
    ({
        data: undefined,
        isLoading: true,
        isError: false,
    }) as UseQueryResult<never>;
/** A read that failed: with nothing read before, or keeping what an earlier read got. */
const failed = <T>(data?: T) =>
    ({ data, isLoading: false, isError: true }) as UseQueryResult<T>;

const ITEMS = [{ id: 1, marcher_id: 10 }] as Results[0]["data"];
const GEOMETRY = [{ item_id: 1, beat_id: 0 }] as Results[1]["data"];

const reads = (overrides: Partial<Record<0 | 1 | 2 | 3, unknown>> = {}) =>
    [
        overrides[0] ?? ok(ITEMS),
        overrides[1] ?? ok(GEOMETRY),
        overrides[2] ?? ok([]),
        overrides[3] ?? ok([]),
    ] as Results;

describe("_combineShowFieldItemsQueries", () => {
    it("is ready with every read answered", () => {
        const combined = _combineShowFieldItemsQueries(reads());
        expect(combined).toMatchObject({ isLoading: false, hasError: false });
        expect(combined.itemRows).toBe(ITEMS);
        expect(combined.geometry).toBe(GEOMETRY);
    });

    it.each([0, 1, 2, 3] as const)(
        "waits while read %i hasn't answered",
        (index) => {
            expect(
                _combineShowFieldItemsQueries(reads({ [index]: waiting() })),
            ).toMatchObject({ isLoading: true, hasError: false });
        },
    );

    it.each([0, 1] as const)(
        "fails when read %i (the items or their Outlines) fails with nothing read before",
        (index) => {
            expect(
                _combineShowFieldItemsQueries(reads({ [index]: failed() })),
            ).toMatchObject({ isLoading: false, hasError: true });
        },
    );

    it("keeps drawing the props when a refetch fails after a good read", () => {
        const combined = _combineShowFieldItemsQueries(
            reads({ 0: failed(ITEMS), 1: failed(GEOMETRY) }),
        );
        expect(combined).toMatchObject({ isLoading: false, hasError: false });
        expect(combined.itemRows).toBe(ITEMS);
    });

    it("treats a failed cues or assets read as none, as the rest of the app does", () => {
        const combined = _combineShowFieldItemsQueries(
            reads({ 2: failed(), 3: failed() }),
        );
        expect(combined).toMatchObject({ isLoading: false, hasError: false });
        expect(combined.cues).toEqual([]);
        expect(combined.assets).toBeUndefined();
    });
});

/** Prop 1 (marcher 10) named "Riser", and equipment 2 (marcher 20) with a built-in model */
const ROWS = [
    {
        id: 1,
        created_at: "2026-01-02 03:04:05",
        marcher_id: 10,
        kind: "prop",
        color: "rgba(255, 0, 0, 1)",
        locked: 0,
        model: null,
        marcher: { name: "Riser", drill_prefix: "P", drill_order: 1 },
    },
    {
        id: 2,
        created_at: "2026-01-02 03:04:05",
        marcher_id: 20,
        kind: "equipment",
        color: null,
        locked: 1,
        model: "pit/marimba-5.0",
        marcher: { name: "", drill_prefix: "E", drill_order: 2 },
    },
] as unknown as Results[0]["data"];
/** Beat 0, then two half-second beats */
const BEATS = [
    { id: 0, index: 0, duration: 0 },
    { id: 1, index: 1, duration: 0.5 },
    { id: 2, index: 2, duration: 0.5 },
];
const SETTINGS = {
    hiddenPropIds: {},
    showPropNames: false,
    propNameOverrides: {},
};
const built = (settings: Partial<typeof SETTINGS> = {}, cues: unknown[] = []) =>
    showFieldItemsFrom(
        { itemRows: ROWS!, geometry: [], cues: cues as never, assets: [] },
        BEATS,
        { ...SETTINGS, ...settings },
    );

describe("showFieldItemsFrom", () => {
    it("lists the items with their colors, locks and models", () => {
        const { data } = built();
        expect([...data.itemIds]).toEqual([10, 20]);
        expect(data.colors?.get(10)).toEqual({ r: 255, g: 0, b: 0, a: 1 });
        expect([...(data.locked ?? [])]).toEqual([20]);
        expect(data.models?.get(20)).toBe("pit/marimba-5.0");
        expect(data.hidden.size).toBe(0);
    });

    it("leaves out the props hidden in the Props panel, not others with the same id", () => {
        const hidden = (key: string) => [
            ...built({ hiddenPropIds: { [key]: true } }).data.hidden,
        ];
        expect(hidden("1@2026-01-02 03:04:05")).toEqual([10]);
        // Another show's prop 1, or one deleted from this show
        expect(hidden("1@2025-01-02 03:04:05")).toEqual([]);
    });

    it("labels a prop with its name only when names are shown", () => {
        expect(built().labels.get(10)).toBe("");
        expect(built({ showPropNames: true }).labels.get(10)).toBe("Riser");
        expect(built({ showPropNames: true }).labels.get(20)).toBe("E2");
        expect(
            built({
                propNameOverrides: { "1@2026-01-02 03:04:05": true },
            }).labels.get(10),
        ).toBe("Riser");
    });

    it("turns a prop with its path when it faces its direction of travel", () => {
        const travel = {
            id: 901,
            type: "facing",
            beatId: 1,
            value: "builtin:facing.travel",
            settings: {},
            length: null,
            transition: null,
            marcherIds: [10],
        };
        const { turns } = showFieldItemsFrom(
            {
                itemRows: ROWS!,
                geometry: [],
                cues: [travel] as never,
                assets: [],
            },
            BEATS,
            SETTINGS,
            // toward side 2 on count 0, then toward the audience
            () =>
                travelHeadings(
                    2,
                    (c) => [Math.min(c, 1), Math.max(c - 1, 0)],
                    0.01,
                ),
        ).data;
        expect(turns?.get(10)?.(1.5)).toBeCloseTo(-90);
        expect(turns?.get(10)?.(2.5)).toBeCloseTo(0);
    });

    it("turns a prop by its Facing cues, and equipment not at all", () => {
        const facingSide2 = {
            id: 900,
            type: "facing",
            beatId: 1,
            value: "builtin:facing.angle",
            settings: { degrees: 90 },
            length: null,
            transition: null,
            marcherIds: [10],
        };
        const { turns } = built({}, [facingSide2]).data;
        // Facing side 2 (90°) draws at rotation −90 from its cue's count on
        expect(turns?.get(10)?.(2)).toBe(-90);
        expect(turns?.has(20)).toBe(false);
    });
});
