import { describe, expect } from "vitest";
import { createResolver } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getTestWithHistory } from "@/test/history";
import { readTimelineTables } from "@/timeline/timelineRows";
import { performRedo, performUndo } from "../history";
import { moveMarchersInTarget } from "../timelineMoves";
import { createCues, getCues } from "../cues";
import {
    createItems,
    getItemGeometry,
    getItems,
    setItemGeometry,
    updateItems,
    type NewItemArgs,
} from "../items";
import {
    MIN_MODEL_SIDE_M,
    changePropsModel,
    modelOutlineSize,
} from "../itemReplace";

/**
 * Change model (ADR 0010 D-9, amendment 2026-12-11): a prop's `items.model` and its Outline
 * change in place, in one undo step, as equipment's model does.
 */

const CRATE = "library:crate@" + "a".repeat(64);
const PANEL = "library:panel@" + "b".repeat(64);
/** A crate 0.5 m across, 0.4 m deep and 1 m tall */
const CRATE_SIZE = { width: 0.5, depth: 0.4, height: 1 };
/** A flat floor panel: no height of its own */
const PANEL_SIZE = { width: 2, depth: 1, height: 0 };
const BANNER = "library:banner@" + "c".repeat(64);
/** A flat standing banner: as an imported plane, it has no depth */
const BANNER_SIZE = { width: 2, depth: 0, height: 1 };

const beatsInOrder = async (db: DbConnection) =>
    (
        await db
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(schema.beats.position)
            .all()
    ).map((b) => b.id);

const box = (
    beatId: number,
    extra: Partial<NewItemArgs> = {},
): NewItemArgs => ({
    kind: "prop",
    name: "Box",
    surfaceType: "platform",
    home: [100, 100],
    beatId,
    geometry: {
        outlineType: "rectangle",
        width: 3,
        depth: 0.3,
        height: 2,
    },
    ...extra,
});

const positionAt = async (db: DbConnection, marcherId: number, beat: number) =>
    createResolver((await readTimelineTables(db)).snapshot).positionAt(
        marcherId,
        beat,
    );

describe("modelOutlineSize", () => {
    it("matches the old height, the footprint in the model's proportions", () => {
        expect(
            modelOutlineSize({ width: 3, depth: 0.3, height: 2 }, CRATE_SIZE),
        ).toEqual({ width: 1, depth: 0.8, height: 2 });
    });

    it("falls back to the model's own size for a prop with no height", () => {
        expect(
            modelOutlineSize({ width: 3, depth: 3, height: 0 }, CRATE_SIZE),
        ).toEqual(CRATE_SIZE);
    });

    it("falls back to the model's own size for a flat model", () => {
        expect(
            modelOutlineSize({ width: 3, depth: 3, height: 2 }, PANEL_SIZE),
        ).toEqual(PANEL_SIZE);
    });

    it("keeps each side of the footprint at least the smallest one an Outline can have", () => {
        expect(
            modelOutlineSize({ width: 3, depth: 0.3, height: 2 }, BANNER_SIZE),
        ).toEqual({ width: 4, depth: MIN_MODEL_SIDE_M, height: 2 });
        expect(
            modelOutlineSize(
                { width: 3, depth: 3, height: 0 },
                { width: Number.NaN, depth: -1, height: Number.NaN },
            ),
        ).toEqual({
            width: MIN_MODEL_SIDE_M,
            depth: MIN_MODEL_SIDE_M,
            height: 0,
        });
    });
});

describeDbTests("changePropsModel", (it) => {
    const testWithHistory = getTestWithHistory(it, [
        schema.marchers,
        schema.items,
        schema.item_geometry,
        schema.timeline_assignments,
    ]);

    testWithHistory(
        "keeps the prop's drill, moves, Platform surface, color and lock, and each Outline change's count and transition",
        async ({ db, marchersAndPages }) => {
            expect(marchersAndPages).toBeDefined();
            const beats = await beatsInOrder(db);
            const [old] = await createItems({
                db,
                newItems: [box(beats[0]!)],
            });
            // Moves over pages 1 and 2, and shrinks on beat 9
            await moveMarchersInTarget({
                db,
                target: { kind: "range", start: 1, end: 17 },
                moves: [{ marcherId: old!.marcher_id, x: 300, y: 200 }],
            });
            // Locked after its moves: a lock keeps the field from moving it
            await updateItems({
                db,
                modifiedItems: [
                    {
                        itemId: old!.id,
                        color: "rgba(255, 0, 0, 1)",
                        locked: true,
                    },
                ],
            });
            await setItemGeometry({
                db,
                itemId: old!.id,
                beatId: beats[9]!,
                geometry: {
                    outlineType: "rectangle",
                    width: 3,
                    depth: 0.3,
                    height: 1,
                    transitionLength: 4,
                },
            });
            const marcherBefore = (await getItems({ db }))[0]!.marcher;

            await changePropsModel({
                db,
                changes: [{ itemId: old!.id, model: CRATE, sizeM: CRATE_SIZE }],
            });

            const items = await getItems({ db });
            expect(items).toHaveLength(1);
            expect(items[0]).toMatchObject({
                id: old!.id,
                marcher_id: old!.marcher_id,
                kind: "prop",
                model: CRATE,
                // A Platform is chosen on purpose: it stays one
                surface_type: "platform",
                color: "rgba(255, 0, 0, 1)",
                locked: true,
            });
            expect(items[0]!.marcher).toEqual(marcherBefore);
            expect(await positionAt(db, old!.marcher_id, 0)).toEqual([
                100, 100,
            ]);
            expect(await positionAt(db, old!.marcher_id, 17)).toEqual([
                300, 200,
            ]);
            // Each Outline change keeps its count and transition; its height is the old one's
            expect(
                (await getItemGeometry({ db })).map((g) => ({
                    item: g.item_id,
                    beat: g.beat_id,
                    size: [g.width, g.depth, g.height],
                    transition: g.transition_length,
                })),
            ).toEqual([
                {
                    item: old!.id,
                    beat: beats[0],
                    size: [1, 0.8, 2],
                    transition: 1,
                },
                {
                    item: old!.id,
                    beat: beats[9],
                    size: [0.5, 0.4, 1],
                    transition: 4,
                },
            ]);
        },
    );

    testWithHistory(
        "changes the prop's model in place: same id, place in the list, drill and cues, and one undo brings the old model and Outline back",
        async ({ db, marchersAndPages }) => {
            expect(marchersAndPages).toBeDefined();
            const beats = await beatsInOrder(db);
            const [riser, ramp] = await createItems({
                db,
                newItems: [
                    box(beats[0]!),
                    box(beats[0]!, { name: "Ramp", home: [200, 100] }),
                ],
            });
            await setItemGeometry({
                db,
                itemId: riser!.id,
                beatId: beats[9]!,
                geometry: {
                    outlineType: "polygon",
                    width: 3,
                    depth: 0.3,
                    height: 1,
                    customOutline: [
                        [0, 0],
                        [1, 0],
                        [0, 1],
                    ],
                },
            });
            // The prop's turn lives in its Facing cue (ADR 0015)
            await createCues({
                db,
                newCues: [
                    {
                        type: "facing",
                        beatId: beats[4]!,
                        value: "builtin:facing.angle",
                        settings: { degrees: 90 },
                        marcherIds: [riser!.marcher_id],
                        transition: 4,
                    },
                ],
            });
            const snapshot = async () => ({
                items: await getItems({ db }),
                geometry: await getItemGeometry({ db }),
                cues: await getCues({ db }),
            });
            const before = await snapshot();

            const [changed] = await changePropsModel({
                db,
                changes: [
                    { itemId: riser!.id, model: CRATE, sizeM: CRATE_SIZE },
                ],
            });

            const after = await snapshot();
            expect(changed).toMatchObject({ id: riser!.id, model: CRATE });
            // The same items, in the same order, on the same drills
            expect(after.items.map((i) => [i.id, i.marcher_id])).toEqual([
                [riser!.id, riser!.marcher_id],
                [ramp!.id, ramp!.marcher_id],
            ]);
            expect(after.items.map((i) => i.marcher)).toEqual(
                before.items.map((i) => i.marcher),
            );
            // The same Outline rows, each wearing the model's outline at its height
            expect(after.geometry.map((g) => [g.id, g.item_id])).toEqual(
                before.geometry.map((g) => [g.id, g.item_id]),
            );
            expect(
                after.geometry
                    .filter((g) => g.item_id === riser!.id)
                    .map((g) => [
                        g.outline_type,
                        g.custom_outline,
                        g.width,
                        g.depth,
                        g.height,
                    ]),
            ).toEqual([
                ["rectangle", null, 1, 0.8, 2],
                ["rectangle", null, 0.5, 0.4, 1],
            ]);
            // Its Facing cue stays as it was
            expect(after.cues).toEqual(before.cues);
            expect(after.cues).toEqual([
                expect.objectContaining({
                    type: "facing",
                    settings: { degrees: 90 },
                    marcherIds: [riser!.marcher_id],
                }),
            ]);

            await performUndo(db);
            expect(await snapshot()).toEqual(before);
            await performRedo(db);
            expect(await snapshot()).toEqual(after);
        },
    );

    it("changes several props in one undo step", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const beats = await beatsInOrder(db);
        const created = await createItems({
            db,
            newItems: [
                box(beats[0]!),
                box(beats[0]!, { name: "Ramp", home: [200, 100] }),
            ],
        });
        const snapshot = async () => ({
            items: await getItems({ db }),
            geometry: await getItemGeometry({ db }),
        });
        const before = await snapshot();

        await changePropsModel({
            db,
            changes: created.map((item) => ({
                itemId: item.id,
                model: CRATE,
                sizeM: CRATE_SIZE,
            })),
        });
        const after = await snapshot();
        expect(after.items.map((i) => [i.id, i.model])).toEqual(
            created.map((item) => [item.id, CRATE]),
        );

        await performUndo(db);
        expect(await snapshot()).toEqual(before);
        await performRedo(db);
        expect(await snapshot()).toEqual(after);
    });

    it("leaves a prop that already wears the model as it is", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const beats = await beatsInOrder(db);
        const [item] = await createItems({
            db,
            newItems: [box(beats[0]!, { model: CRATE })],
        });
        const before = await getItems({ db });

        const result = await changePropsModel({
            db,
            changes: [{ itemId: item!.id, model: CRATE, sizeM: CRATE_SIZE }],
        });

        expect(result.map((i) => i.id)).toEqual([item!.id]);
        expect(await getItems({ db })).toEqual(before);
    });

    it("changes a model prop to another model at the model's own size, and keeps it a Floor prop", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const beats = await beatsInOrder(db);
        const [floor] = await createItems({
            db,
            newItems: [
                box(beats[0]!, {
                    surfaceType: "floor",
                    model: PANEL,
                    geometry: {
                        outlineType: "polygon",
                        width: 4,
                        depth: 2,
                        customOutline: [
                            [0, 0],
                            [1, 0],
                            [0, 1],
                        ],
                    },
                }),
            ],
        });

        const [changed] = await changePropsModel({
            db,
            changes: [{ itemId: floor!.id, model: CRATE, sizeM: CRATE_SIZE }],
        });

        // The surface stays as it was, even for a model that stands up
        expect(changed).toMatchObject({
            id: floor!.id,
            model: CRATE,
            surface_type: "floor",
        });
        // A model draws in its own outline: the drawn polygon goes
        expect(await getItemGeometry({ db })).toEqual([
            expect.objectContaining({
                outline_type: "rectangle",
                custom_outline: null,
                width: 0.5,
                depth: 0.4,
                height: 1,
            }),
        ]);
    });

    testWithHistory(
        "keeps each prop's surface and roll-out, and one undo brings the old models back",
        async ({ db, marchersAndPages }) => {
            expect(marchersAndPages).toBeDefined();
            const beats = await beatsInOrder(db);
            const [tarp, mat] = await createItems({
                db,
                newItems: [
                    box(beats[0]!, {
                        surfaceType: "floor",
                        geometry: {
                            outlineType: "rectangle",
                            width: 4,
                            depth: 2,
                            rollsOutFrom: "front",
                        },
                    }),
                    box(beats[0]!, {
                        name: "Mat",
                        surfaceType: "obstacle",
                        home: [200, 100],
                    }),
                ],
            });
            const snapshot = async () => ({
                items: await getItems({ db }),
                geometry: await getItemGeometry({ db }),
            });
            const before = await snapshot();

            await changePropsModel({
                db,
                changes: [
                    { itemId: tarp!.id, model: CRATE, sizeM: CRATE_SIZE },
                    { itemId: mat!.id, model: PANEL, sizeM: PANEL_SIZE },
                ],
            });

            const after = await snapshot();
            expect(after.items.map((i) => [i.id, i.surface_type])).toEqual([
                [tarp!.id, "floor"],
                [mat!.id, "obstacle"],
            ]);
            // The Floor prop still rolls out
            expect(
                after.geometry.map((g) => [
                    g.item_id,
                    g.rolls_out,
                    g.leading_edge,
                ]),
            ).toEqual([
                [tarp!.id, 1, "front"],
                [mat!.id, 0, null],
            ]);

            await performUndo(db);
            expect(await snapshot()).toEqual(before);
            expect(before.geometry[0]).toMatchObject({
                rolls_out: 1,
                leading_edge: "front",
            });
            await performRedo(db);
            expect(await snapshot()).toEqual(after);
        },
    );

    it("changes a prop to a model that has no depth, such as a flat standing banner", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const beats = await beatsInOrder(db);
        const [old] = await createItems({ db, newItems: [box(beats[0]!)] });

        const [changed] = await changePropsModel({
            db,
            changes: [{ itemId: old!.id, model: BANNER, sizeM: BANNER_SIZE }],
        });

        expect(changed).toMatchObject({ id: old!.id, model: BANNER });
        expect(await getItemGeometry({ db })).toEqual([
            expect.objectContaining({
                item_id: old!.id,
                width: 4,
                depth: MIN_MODEL_SIDE_M,
                height: 2,
            }),
        ]);
    });

    it("refuses equipment and an item the show doesn't have, changing nothing", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const beats = await beatsInOrder(db);
        const [prop, rifle] = await createItems({
            db,
            newItems: [
                box(beats[0]!),
                {
                    kind: "equipment",
                    name: "Rifle",
                    home: [0, 0],
                    beatId: beats[0]!,
                    geometry: {
                        outlineType: "rectangle",
                        width: 0.1,
                        depth: 1,
                    },
                },
            ],
        });
        const before = await getItems({ db });

        await expect(
            changePropsModel({
                db,
                changes: [
                    { itemId: prop!.id, model: CRATE, sizeM: CRATE_SIZE },
                    { itemId: rifle!.id, model: CRATE, sizeM: CRATE_SIZE },
                ],
            }),
        ).rejects.toThrow(/only a prop/i);
        await expect(
            changePropsModel({
                db,
                changes: [{ itemId: 9999, model: CRATE, sizeM: CRATE_SIZE }],
            }),
        ).rejects.toThrow(/no item/i);
        expect(await getItems({ db })).toEqual(before);
    });
});
