import { describe, expect, it } from "vitest";
import type Beat from "@/global/classes/Beat";
import type Marcher from "@/global/classes/Marcher";
import {
    drillChartPropsFrom,
    type DrillChartPropReads,
} from "../readDrillChartProps";

/** Prop 1 (marcher 10), a 4 × 2 m rectangle made on beat 0 */
const ITEMS = [
    {
        id: 1,
        marcher_id: 10,
        kind: "prop",
        color: null,
        locked: 0,
        model: null,
        marcher: { name: "", drill_prefix: "P", drill_order: 1 },
    },
];
const GEOMETRY = [
    {
        item_id: 1,
        beat_id: 0,
        outline_type: "rectangle",
        width: 4,
        depth: 2,
        height: 0,
        rotation: 0,
        custom_outline: null,
        transition_length: 1,
        rolls_out: 0,
        leading_edge: null,
    },
];
/** Prop 10 goes off the field on beat 2 */
const OFF_ON_BEAT_2 = [
    {
        id: 900,
        type: "visible",
        beatId: 2,
        value: "builtin:visible.off",
        settings: {},
        length: null,
        transition: null,
        marcherIds: [10],
    },
];
const BEATS = [0, 1, 2, 3].map((i) => ({
    id: i,
    index: i,
    position: i,
    duration: i === 0 ? 0 : 0.5,
})) as unknown as Beat[];
const PERFORMERS = [{ id: 1, section: "Trumpet" }] as unknown as Marcher[];
const SETTINGS = {
    hiddenPropIds: {},
    showPropNames: false,
    propNameOverrides: {},
};

const ok = <T>(value: T): PromiseFulfilledResult<T> => ({
    status: "fulfilled",
    value,
});
const failed: PromiseRejectedResult = {
    status: "rejected",
    reason: new Error("no such table"),
};
const reads = (overrides: Partial<Record<0 | 1 | 2 | 3, unknown>> = {}) =>
    [
        overrides[0] ?? ok(ITEMS),
        overrides[1] ?? ok(GEOMETRY),
        overrides[2] ?? ok(OFF_ON_BEAT_2),
        overrides[3] ?? ok([]),
    ] as DrillChartPropReads;

const from = (r: DrillChartPropReads) =>
    drillChartPropsFrom(r, BEATS, PERFORMERS, SETTINGS);

describe("drillChartPropsFrom (#1589, the agents' page preview)", () => {
    it("gives the props, and takes a prop off the field from its Visible cue", () => {
        const { items, offFieldAt } = from(reads());
        expect([...items!.data.itemIds]).toEqual([10]);
        expect(offFieldAt!(10, 1)).toBe(false);
        expect(offFieldAt!(10, 3)).toBe(true);
    });

    it.each([0, 1] as const)(
        "draws no props, and still draws the chart, when read %i (the items or their Outlines) fails",
        (index) => {
            const { items, offFieldAt } = from(reads({ [index]: failed }));
            expect(items).toBeUndefined();
            expect(offFieldAt).not.toBeUndefined();
        },
    );

    it("reads a failed cues read as no cues: nobody off the field", () => {
        const { items, offFieldAt } = from(reads({ 2: failed }));
        expect([...items!.data.itemIds]).toEqual([10]);
        expect(offFieldAt).toBeNull();
    });

    it("reads a failed assets read as no imported models", () => {
        const { items } = from(reads({ 3: failed }));
        expect([...items!.data.itemIds]).toEqual([10]);
    });
});
