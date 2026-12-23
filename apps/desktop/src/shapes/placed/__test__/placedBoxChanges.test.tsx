import { afterEach, expect, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { eq } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import {
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import {
    startTimelineResolver,
    stopTimelineResolver,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import {
    placedBoxesRead,
    usePlacedBoxChanges,
    usePlacedBoxStore,
} from "../placedBoxStore";

const reads = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/db-functions/shapeRecipes", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("@/db-functions/shapeRecipes")>();
    return {
        ...actual,
        readAllShapeRecipes: (
            ...args: Parameters<typeof actual.readAllShapeRecipes>
        ) => {
            reads.count += 1;
            return actual.readAllShapeRecipes(...args);
        },
    };
});

/** Two marchers in a line on move 1, placed by a line recipe, and a slot destination to move */
const seedShow = (db: DbConnection) =>
    transactionWithHistory(db, "seedShow", async (tx) => {
        await tx.insert(schema.marchers).values(
            [1, 2].map((id) => ({
                id,
                section: "Brass",
                drill_prefix: "B",
                drill_order: id,
                home_x: 2 * id,
                home_y: 0,
            })),
        );
        await tx
            .insert(schema.timelines)
            .values({ id: 1, name: "Opener", start_beat: 1, end_beat: 9 });
        await tx.insert(schema.timeline_transitions).values({
            id: 1,
            timeline_id: 1,
            dest_shape_id: null,
            path_style: "direct",
            slot_count: 2,
            start_beat: 1,
            end_beat: 9,
        });
        await tx.insert(schema.timeline_slot_destinations).values(
            [0, 1].map((slot_index) => ({
                id: slot_index + 1,
                transition_id: 1,
                slot_index,
                x: 10 * slot_index,
                y: 10,
            })),
        );
        await tx.insert(schema.timeline_assignments).values(
            [1, 2].map((marcher_id, slot_index) => ({
                id: marcher_id,
                marcher_id,
                transition_id: 1,
                slot_index,
                start_beat: 1,
                end_beat: 9,
            })),
        );
        await tx.insert(schema.timeline_shape_recipes).values({
            id: 1,
            timeline_id: 1,
            kind: "line",
            kind_version: 1,
            params: '{"spots":2}',
            order_mode: "keep",
        });
        await tx.insert(schema.timeline_shape_recipe_marchers).values(
            [1, 2].map((marcher_id, slot) => ({
                recipe_id: 1,
                marcher_id,
                slot,
                x: 10 * slot,
                y: 10,
            })),
        );
    });

afterEach(() => {
    stopTimelineResolver();
});

describeDbTests("placed box changes", (it) => {
    it("reads the recipes for an edit, but not for an undo or redo that writes none of their tables (#1119)", async ({
        db,
    }) => {
        await seedShow(db);
        await startTimelineResolver(db);
        await waitFor(() =>
            expect(useTimelineResolverStore.getState().resolver).not.toBeNull(),
        );
        renderHook(() => usePlacedBoxChanges());
        await waitFor(() =>
            expect(usePlacedBoxStore.getState().recipes).toHaveLength(1),
        );
        await placedBoxesRead();

        // Each step bumps the resolver version, as rapid undo and redo do
        const settles = async (action: () => Promise<unknown>) => {
            const version = useTimelineResolverStore.getState().version;
            await action();
            await waitFor(() =>
                expect(
                    useTimelineResolverStore.getState().version,
                ).toBeGreaterThan(version),
            );
            await new Promise((resolve) => setTimeout(resolve, 20));
            await placedBoxesRead();
        };
        const moveDestination = (x: number) =>
            transactionWithHistory(db, "moveSlot", (tx) =>
                tx
                    .update(schema.timeline_slot_destinations)
                    .set({ x })
                    .where(eq(schema.timeline_slot_destinations.id, 1)),
            );

        let before = reads.count;
        // An edit's tables aren't known: it reads them once
        await settles(() => moveDestination(4));
        expect(reads.count - before).toBe(1);

        before = reads.count;
        await settles(() => performUndo(db));
        await settles(() => performRedo(db));
        expect(reads.count - before).toBe(0);
    });

    it("reads the recipes for an undo and redo that write them", async ({
        db,
    }) => {
        await seedShow(db);
        await startTimelineResolver(db);
        renderHook(() => usePlacedBoxChanges());
        await waitFor(() =>
            expect(usePlacedBoxStore.getState().recipes).toHaveLength(1),
        );
        await placedBoxesRead();

        await transactionWithHistory(db, "reverseRecipe", (tx) =>
            tx
                .update(schema.timeline_shape_recipes)
                .set({ reverse: true })
                .where(eq(schema.timeline_shape_recipes.id, 1)),
        );
        await placedBoxesRead();
        await waitFor(() =>
            expect(usePlacedBoxStore.getState().recipes[0]?.reverse).toBe(true),
        );

        const before = reads.count;
        await performUndo(db);
        await placedBoxesRead();
        await waitFor(() =>
            expect(usePlacedBoxStore.getState().recipes[0]?.reverse).toBe(
                false,
            ),
        );
        await performRedo(db);
        await placedBoxesRead();
        await waitFor(() =>
            expect(usePlacedBoxStore.getState().recipes[0]?.reverse).toBe(true),
        );
        expect(reads.count - before).toBe(2);
    });
});
