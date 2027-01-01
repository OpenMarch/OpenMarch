import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type Marcher from "@/global/classes/Marcher";
import { arcTool } from "../arc/arcTool";
import { boxTool } from "../box/boxTool";
import { circleTool } from "../circle/circleTool";
import { copyFormation, pasteFormation } from "../clipboard/copyPaste";
import {
    clearPicture,
    copiedPicture,
    keepPicture,
} from "../clipboard/pictureStore";
import { setShapeField, type ShapeField } from "../field/shapeField";
import { shapeContextFor } from "../field/shapeFieldContext";
import { lineTool } from "../line/lineTool";
import { useBoxSelectionStore } from "../placed/boxSelectionStore";
import type { PlacedBox } from "../placed/placedBox";
import { placementOf } from "../tool/shapePlacement";
import { closeShapeTool, useShapeToolStore } from "../tool/shapeToolStore";
import { toolEnvFor } from "../tool/toolEnv";
import type { AnyToolKind } from "../tool/toolKind";
import {
    openTool,
    pointerMove,
    press,
    release,
    slotsOf,
} from "../tool/toolMachine";
import type { XY } from "../types";

/**
 * Paste exactly into another show whose field is another size: the copied formation is kept from
 * one show to the next, and Paste exactly puts it "at the exact place on the field it was copied
 * from". Fields' coordinates count from a corner, so the place is counted from the 50 and the
 * front sideline, as every coordinate the app shows is.
 */

const {
    HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES: NO_END_ZONES,
    HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES: WITH_END_ZONES,
    COLLEGE_FOOTBALL_FIELD_NO_END_ZONES: COLLEGE_NO_END_ZONES,
    // 21⅓ steps less deep, and 10 yards shorter at each end
    SIX_MAN_FOOTBALL_FIELD_NO_END_ZONES: SIX_MAN,
} = FieldPropertiesTemplates;

/** The field with end zones, in 30-inch (6 to 5) steps */
const BIG_STEPS = new FieldProperties({
    name: "6 to 5 steps",
    xCheckpoints: WITH_END_ZONES.xCheckpoints,
    yCheckpoints: WITH_END_ZONES.yCheckpoints,
    stepSizeInches: 30,
});

/** Steps from the 50 and the front sideline, as a place on `field` */
const place = (field: FieldProperties, p: XY): XY => ({
    x: field.centerFrontPoint.xPixels + p.x * field.pixelsPerStep,
    y: field.centerFrontPoint.yPixels - p.y * field.pixelsPerStep,
});

const round = (v: number) => Math.round(v * 1000) / 1000 + 0;

const stepsOf = (field: FieldProperties, p: XY): XY => ({
    x: round((p.x - field.centerFrontPoint.xPixels) / field.pixelsPerStep),
    y: round((field.centerFrontPoint.yPixels - p.y) / field.pixelsPerStep),
});

const sorted = (points: readonly XY[]) =>
    [...points].sort((a, b) => a.x - b.x || a.y - b.y);

/** `field` with marchers 1, 2, 3… standing at `steps` */
const fieldWith = (
    fieldProperties: FieldProperties,
    steps: readonly XY[],
): ShapeField => {
    const at = new Map(steps.map((p, i) => [i + 1, place(fieldProperties, p)]));
    return {
        fieldProperties,
        zoom: () => 1,
        marchers: () =>
            [...at.keys()].map(
                (id) =>
                    ({
                        id,
                        drill_prefix: "T",
                        drill_order: id,
                        drill_number: `T${id}`,
                        section: "Trumpet",
                    }) as unknown as Marcher,
            ),
        drawn: (ids) =>
            new Map(
                ids.flatMap((id) => {
                    const p = at.get(id);
                    return p ? [[id, p] as const] : [];
                }),
            ),
    };
};

const showField = (field: FieldProperties, steps: readonly XY[]) => {
    const shown = fieldWith(field, steps);
    setShapeField({ ...shown, fieldProperties: () => field });
};

/** On the 50, and 8 and 16 steps to its right, on and behind the front hash */
const COPIED: readonly XY[] = [
    { x: 0, y: 28 },
    { x: 8, y: 28 },
    { x: 16, y: 32 },
];
/** `n` marchers in a row off to side 1, on whole steps */
const elsewhere = (n: number): XY[] =>
    Array.from({ length: n }, (_, i) => ({ x: -40 + 4 * i, y: 10 }));
const idsTo = (n: number) => Array.from({ length: n }, (_, i) => i + 1);

/** Copies marchers standing at `steps` on `field` */
const copyOn = async (field: FieldProperties, steps = COPIED) => {
    showField(field, steps);
    expect(await copyFormation(idsTo(steps.length))).toBe(true);
};

/** Where a paste of what's copied onto `n` marchers opens on `field`, in steps */
const pasteOn = (
    field: FieldProperties,
    options: Parameters<typeof pasteFormation>[1] = { inPlace: true },
    n = 3,
): XY[] => {
    showField(field, elsewhere(n));
    expect(pasteFormation(idsTo(n), options)).toBe(true);
    const spots = slotsOf(
        useShapeToolStore.getState().tool!,
        shapeContextFor(fieldWith(field, [])),
    );
    return sorted(spots.map((s) => stepsOf(field, s)));
};

const pastedExactly = async (from: FieldProperties, to: FieldProperties) => {
    await copyOn(from);
    return pasteOn(to);
};

const startOver = () => {
    closeShapeTool();
    clearPicture();
    setShapeField(null);
    useBoxSelectionStore.setState({ selected: null });
    // The mirror point last used too
    localStorage.clear();
};
beforeEach(startOver);
afterEach(startOver);

describe("Paste exactly in a show with another field", () => {
    it("lands where it was copied on a field of the same size", async () => {
        expect(await pastedExactly(NO_END_ZONES, COLLEGE_NO_END_ZONES)).toEqual(
            COPIED,
        );
    });

    it("lands on the same yard lines on a field with end zones", async () => {
        expect(await pastedExactly(NO_END_ZONES, WITH_END_ZONES)).toEqual(
            COPIED,
        );
    });

    it("lands on the same yard lines on a field without them", async () => {
        expect(await pastedExactly(WITH_END_ZONES, NO_END_ZONES)).toEqual(
            COPIED,
        );
    });

    it("lands as far from the front on a field less deep", async () => {
        expect(await pastedExactly(NO_END_ZONES, SIX_MAN)).toEqual(COPIED);
    });

    it("lands as many steps from the 50 and the front in another step size", async () => {
        expect(await pastedExactly(NO_END_ZONES, BIG_STEPS)).toEqual(COPIED);
    });

    it("pastes a picture that doesn't say where its field's front center was as before", async () => {
        await copyOn(NO_END_ZONES);
        const { centerFront: _centerFront, ...older } = copiedPicture()!;
        keepPicture(older);
        // Measured from the corner, 10 yards of end zone to the left
        expect(pasteOn(WITH_END_ZONES)).toEqual(
            COPIED.map((p) => ({ x: p.x - 16, y: p.y })),
        );
    });
});

describe("a whole shape in a show with another field", () => {
    const N = 12;
    const KINDS: readonly [string, AnyToolKind][] = [
        ["a box", boxTool],
        ["a circle", circleTool],
        ["a line", lineTool],
        ["an arc", arcTool],
    ];

    /** Copies a shape of `kind` drawn for 12 on `field`, whole; its spots, in steps */
    const copyShapeOn = async (field: FieldProperties, kind: AnyToolKind) => {
        const empty = fieldWith(field, []);
        const env = toolEnvFor(empty);
        const ctx = shapeContextFor(empty);
        const marchers = idsTo(N).map((id, i) => ({
            id,
            at: place(field, { x: i, y: 0 }),
            drillRank: i,
        }));
        let tool = openTool(kind, marchers);
        tool = press(tool, place(field, { x: 4, y: 40 }), env);
        tool = pointerMove(tool, place(field, { x: 20, y: 28 }), env);
        tool = release(tool, ctx);
        const { members, recipe } = placementOf(tool, ctx)!;
        const { spots, ...params } = recipe.params as { spots: number };
        const at = new Map(members.map((m) => [m.marcherId, m]));
        const steps = idsTo(N).map((id) => stepsOf(field, at.get(id)!));
        useBoxSelectionStore.setState({
            selected: {
                recipe: { ...recipe, id: 1, timelineId: 1, members },
                kind,
                params,
                spots,
                endBeat: 0,
            } as unknown as PlacedBox,
        });
        await copyOn(field, steps);
        expect(copiedPicture()?.shape?.kind).toBe(kind.shape.id);
        return sorted(steps);
    };

    it.each(KINDS)(
        "%s pastes exactly on the same yard lines, still a shape",
        async (_name, kind) => {
            const copied = await copyShapeOn(NO_END_ZONES, kind);
            const pasted = pasteOn(WITH_END_ZONES, { inPlace: true }, N);
            expect(useShapeToolStore.getState().tool!.kind).toBe(kind);
            expect(pasted).toEqual(copied);
        },
    );

    it.each(KINDS)(
        "%s pastes mirrored through the 50 from where it was copied",
        async (_name, kind) => {
            const copied = await copyShapeOn(NO_END_ZONES, kind);
            expect(pasteOn(WITH_END_ZONES, { mirrored: true }, N)).toEqual(
                sorted(copied.map((p) => ({ x: -p.x + 0, y: p.y }))),
            );
        },
    );

    it.each(KINDS)(
        "%s pastes exactly for fewer marchers where it does on its own field",
        async (_name, kind) => {
            await copyShapeOn(NO_END_ZONES, kind);
            const own = pasteOn(NO_END_ZONES, { inPlace: true }, N - 4);
            closeShapeTool();
            expect(pasteOn(SIX_MAN, { inPlace: true }, N - 4)).toEqual(own);
        },
    );
});

describe("the other pastes in a show with another field", () => {
    it("Paste mirrored mirrors where it was copied through the 50", async () => {
        await copyOn(NO_END_ZONES);
        expect(pasteOn(WITH_END_ZONES, { mirrored: true })).toEqual(
            sorted(COPIED.map((p) => ({ x: -p.x + 0, y: p.y }))),
        );
        // Level with the copy, front to back
        const { point } = useShapeToolStore.getState().tool!.mirror!;
        expect(stepsOf(WITH_END_ZONES, point)).toEqual({ x: 0, y: 30 });
    });

    it("Paste mirrored starts level with the copy on a field less deep", async () => {
        await copyOn(NO_END_ZONES);
        pasteOn(SIX_MAN, { mirrored: true });
        const { point } = useShapeToolStore.getState().tool!.mirror!;
        expect(stepsOf(SIX_MAN, point)).toEqual({ x: 0, y: 30 });
    });

    it("Paste keeps the spots on the half-step grid", async () => {
        await copyOn(NO_END_ZONES);
        const pasted = pasteOn(SIX_MAN, {});
        expect(pasted.map((p) => ({ x: p.x % 0.5, y: p.y % 0.5 }))).toEqual(
            pasted.map(() => ({ x: expect.closeTo(0), y: expect.closeTo(0) })),
        );
    });
});
