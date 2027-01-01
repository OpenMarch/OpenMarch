import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import {
    saveShapeRecipeInTransaction,
    type ShapeRecipeMember,
} from "@/db-functions/shapeRecipes";
import { forEditAskedNow } from "@/db-functions/history";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { toastTimelineError } from "@/timeline/timelineErrorMessages";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import { toolEnvFor } from "../tool/toolEnv";
import type { BoxLeave } from "./boxMembership";
import { nameOf } from "./leftOutToast";
import { closeUp, isPlacedBox, resplit, type BoxRecipe } from "./placedBox";
import { closedOf } from "../distribute/modes";
import { oneMoveForShape, refuseLockedMembers } from "../tool/shapePlacement";

/** One toast per box, so marchers leaving two boxes in one edit can fill either */
const leftBoxToastId = (recipeId: number) => `shape-left-box-${recipeId}`;
const LEFT_BOX_TOAST_MS = 8000;

/** Writes `moves` at the edit's moment, saving a recipe beside them in the same undo step */
export type BoxRewrite = (
    moves: readonly { marcherId: number; x: number; y: number }[],
    afterWrite: (
        tx: DbTransaction,
        timelineId: number | null,
        written: readonly number[],
    ) => Promise<void | boolean>,
    database: DbConnection,
) => Promise<unknown>;

/** The box's remaining members filled in again by `fill`, as one edit; refused with one locked */
async function refill(
    db: DbConnection,
    leave: BoxLeave,
    rewrite: BoxRewrite,
    fill: (
        marchers: {
            id: number;
            at: { x: number; y: number };
            drillRank: number;
        }[],
    ) => BoxRecipe | null,
): Promise<void> {
    const database = forEditAskedNow(db);
    const out = fill(
        leave.members.map((m: ShapeRecipeMember, i) => ({
            id: m.marcherId,
            at: { x: m.x, y: m.y },
            drillRank: i,
        })),
    );
    if (!out) return;
    const inThisMove = oneMoveForShape(out.members.map((m) => m.marcherId));
    try {
        await refuseLockedMembers(
            database,
            out.members.map((m) => m.marcherId),
        );
        await rewrite(
            out.members.map((m) => ({
                marcherId: m.marcherId,
                x: m.x,
                y: m.y,
            })),
            async (tx, timelineId, written) => {
                if (inThisMove(written).length === 0) return false;
                // No keepOrderMarks: Close up and Re-split lay the shape out again, so it redefines the line's order there, as any later shape does (pathways step 4g)
                await saveShapeRecipeInTransaction({
                    tx,
                    timelineId,
                    recipe: { ...leave.box.recipe, params: out.params },
                    members: out.members,
                    replaces:
                        timelineId === leave.timelineId
                            ? leave.recipeId
                            : undefined,
                });
            },
            database,
        );
    } catch (e) {
        toastTimelineError(
            e,
            tolgee.t("shapes.placed.fillError", "Couldn't fill the shape"),
        );
    }
}

/**
 * After marchers leave a shape: "OT3 left the box", with **Close up** (any closed kind) and, for a
 * box, **Re-split** to fill the holes. Ignoring it leaves the holes, and undo puts the marchers back (docs/timeline/research/shapes/07-placed-boxes.md).
 */
export function showLeftBoxToast(
    database: DbConnection,
    leaves: readonly BoxLeave[],
    rewrite: BoxRewrite,
): void {
    for (const leave of leaves) showOne(database, leave, rewrite);
}

function showOne(
    database: DbConnection,
    leave: BoxLeave,
    rewrite: BoxRewrite,
): void {
    const field = currentShapeField();
    if (!field) return;
    const ctx = shapeContextFor(field);
    const env = () => toolEnvFor(field);
    const names = leave.left.map(nameOf);
    const { box } = leave;
    const message = isPlacedBox(box)
        ? names.length === 1
            ? tolgee.t("shapes.box.left.one", "{name} left the box", {
                  name: names[0]!,
              })
            : tolgee.t(
                  "shapes.box.left.many",
                  "{count, plural, one {# left the box} other {# left the box}}",
                  { count: names.length },
              )
        : names.length === 1
          ? tolgee.t(
                "shapes.placed.leftShape.one",
                "{name} left the {shape, select, block {box} circle {circle} other {shape}}",
                {
                    name: names[0]!,
                    shape: box.kind.shape.id,
                },
            )
          : tolgee.t(
                "shapes.placed.leftShape.many",
                "{count, plural, one {# left the {shape, select, block {box} circle {circle} other {shape}}} other {# left the {shape, select, block {box} circle {circle} other {shape}}}}",
                { count: names.length, shape: box.kind.shape.id },
            );
    // Every closed kind closes up (#392); an open one (a line, an arc) keeps its holes
    const closesUp =
        closedOf(box.kind, box.params, box.spots) !== undefined &&
        leave.members.length > 0;
    toast.info(message, {
        id: leftBoxToastId(leave.recipeId),
        duration: LEFT_BOX_TOAST_MS,
        ...(closesUp && {
            action: {
                label: tolgee.t("shapes.box.left.closeUp", "Close up"),
                onClick: () =>
                    void refill(database, leave, rewrite, (marchers) =>
                        closeUp(box, marchers, env(), ctx),
                    ),
            },
        }),
        ...(isPlacedBox(box) &&
            leave.members.length > 0 && {
                cancel: {
                    label: tolgee.t("shapes.box.left.resplit", "Re-split"),
                    onClick: () =>
                        void refill(database, leave, rewrite, (marchers) =>
                            resplit(
                                box.params,
                                box.spots,
                                marchers,
                                env(),
                                ctx,
                            ),
                        ),
                },
            }),
        // A toast has two buttons; Undo is the app's own
        description: tolgee.t(
            "shapes.box.left.hint",
            "Their spots stay empty. Undo puts them back.",
        ),
    });
}
