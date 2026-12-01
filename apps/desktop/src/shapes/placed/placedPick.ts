import { useMemo } from "react";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import tolgee from "@/global/singletons/Tolgee";
import { runAction } from "@/shortcuts/registry";
import { SPOT_LABEL_LIMIT } from "../field/fieldModeBase";
import { originsAtStart } from "../field/previewContext";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import {
    pickOverlay,
    pickSubject,
    usePickStore,
    type PickSubject,
} from "../tool/pickByHand";
import { useMovePreviewStore } from "../tool/movePreview";
import { previewDrawing } from "../tool/movePreviewDrawing";
import type { XY } from "../types";
import type { PlacedBox } from "./placedBox";
import { placedOrderChoice } from "./placedOrder";
import { useBoxSelectionStore } from "./boxSelectionStore";

/**
 * Who goes where by hand, Swap two and Preview on a selected placed shape (09-who-goes-where.md):
 * the marchers come from where they stand at the move's start flag, as Recalculate takes them, and
 * go to their spots in the shape. Each pair or swap is saved when made, one undo step each, as the
 * shape's gestures are: the marcher takes the spot and whoever stood there takes the marcher's,
 * so the shape stays full and holes stay holes.
 */

/** What a placed shape's pick session reads and saves through: the selected shape's live mode */
export interface PlacedPickHost {
    /** The shape as it is now, saves included */
    box(): PlacedBox;
    /** Saves members' spots set by hand (marcher id to slot), as one undo step */
    saveSlots(slots: ReadonlyMap<number, number>): void;
}

/** Why there's nothing to pick or preview on `box` here, or null when there is */
export function placedPickRefusal(box: PlacedBox): string | null {
    return originsAtStart(box.recipe.members.map((m) => m.marcherId)).size > 0
        ? null
        : tolgee.t(
              "shapes.placed.pick.noMove",
              "Nobody walks into this shape here. Go to a page that moves into it.",
          );
}

/** The shape's spots on the field */
function spotsOf(box: PlacedBox): XY[] {
    const field = currentShapeField();
    if (!field) return [];
    return box.kind.shape
        .generate(box.params, box.spots, shapeContextFor(field))
        .map((p) => ({ x: p.x, y: p.y }));
}

/** Where each of `ids` starts the move: at the start flag, else where it stands in `box` */
function startsOf(box: PlacedBox, ids: readonly number[]): XY[] {
    const origins = originsAtStart(ids);
    const members = new Map(box.recipe.members.map((m) => [m.marcherId, m]));
    return ids.map((id) => {
        const at = origins.get(id) ?? members.get(id);
        return at ? { x: at.x, y: at.y } : { x: 0, y: 0 };
    });
}

/**
 * A pick session's subject on the placed shape `host` shows, or null when there's no move into
 * it. The marchers are its members as they are now, in that order, for the whole session.
 */
export function placedPickSubject(host: PlacedPickHost): PickSubject | null {
    const first = host.box();
    if (placedPickRefusal(first) !== null) return null;
    const ids = first.recipe.members.map((m) => m.marcherId);
    let cache: {
        box: PlacedBox;
        points: { marchers: XY[]; spots: XY[] };
    } | null = null;
    const slotsNow = () =>
        new Map(host.box().recipe.members.map((m) => [m.marcherId, m.slot]));
    return {
        about: "placed",
        ids: () => ids,
        points() {
            const box = host.box();
            if (cache?.box !== box)
                cache = {
                    box,
                    points: {
                        marchers: startsOf(box, ids),
                        spots: spotsOf(box),
                    },
                };
            return cache.points;
        },
        assignment() {
            const slots = slotsNow();
            return ids.map((id) => slots.get(id) ?? -1);
        },
        pair(pairs) {
            const slots = slotsNow();
            const before = new Map(slots);
            for (const [index, slot] of pairs) {
                const id = ids[index];
                if (id === undefined) continue;
                const was = slots.get(id);
                const there = [...slots].find(([, s]) => s === slot)?.[0];
                if (there !== undefined && there !== id && was !== undefined)
                    slots.set(there, was);
                slots.set(id, slot);
            }
            // A pair already standing that way saves nothing, so leaves no empty undo step
            if ([...slots].some(([id, slot]) => before.get(id) !== slot))
                host.saveSlots(slots);
        },
        swap(a, b) {
            const slots = slotsNow();
            const ia = ids[a];
            const ib = ids[b];
            if (ia === undefined || ib === undefined) return;
            const sa = slots.get(ia);
            const sb = slots.get(ib);
            if (sa === undefined || sb === undefined) return;
            slots.set(ia, sb);
            slots.set(ib, sa);
            host.saveSlots(slots);
        },
        // The show's undo: each pair and swap was saved as one step
        undo: () => void runAction("performUndo"),
        // Saved By hand with everyone where they stand, one undo step
        hand() {
            if (placedOrderChoice(host.box()) !== "hand")
                host.saveSlots(slotsNow());
        },
    };
}

/**
 * The placed shape's drawing while picking on it or previewing its move: where its marchers start
 * (ghosts), its spots, and the picks or the walk over it
 */
export function placedPickDrawing<D extends FieldModeDrawing>(
    drawing: D,
    box: PlacedBox,
): D {
    const picking = pickSubject()?.about === "placed";
    const t = useMovePreviewStore.getState().t;
    if (!picking && t === null) return drawing;
    const session = usePickStore.getState().session;
    // The same object for the same drawing, shape and session: the field reads it as a snapshot
    if (
        last?.drawing === drawing &&
        last.box === box &&
        last.session === (picking ? session : null)
    )
        return finish(last.value as D, box, t);
    const ids = box.recipe.members.map((m) => m.marcherId);
    const based = {
        ...drawing,
        rings: startsOf(box, ids),
        ringIds: ids,
        // The spots, for picking them; the members stand on them
        ...(picking ? { spots: spotsOf(box) } : {}),
    };
    const value = picking
        ? pickOverlay(based, ids.length <= SPOT_LABEL_LIMIT)
        : based;
    last = { drawing, box, session: picking ? session : null, value };
    return finish(value as D, box, t);
}

let last: {
    drawing: object;
    box: PlacedBox;
    session: unknown;
    value: FieldModeDrawing;
} | null = null;

/** With the move previewed part way, the marchers walking from their start to their spot */
function finish<D extends FieldModeDrawing>(
    drawing: D,
    box: PlacedBox,
    t: number | null,
): D {
    if (t === null) return drawing;
    return previewDrawing(drawing, t, () => {
        const ids = box.recipe.members.map((m) => m.marcherId);
        const starts = startsOf(box, ids);
        return box.recipe.members.map((m, i) => ({
            id: m.marcherId,
            from: starts[i]!,
            to: { x: m.x, y: m.y },
        }));
    });
}

/**
 * Why picking and Preview are greyed on the selected placed shape, read again as the selection
 * or the edit window moves; null on an open shape (`open`) or where there's a move into it
 */
export function usePlacedPickRefusal(open: boolean): string | null {
    const box = useBoxSelectionStore((s) => s.selected);
    const selection = useTimelineSelectionStore((s) => s.selection);
    const isolation = useTimelineSelectionStore((s) => s.isolation);
    return useMemo(
        () => (open || !box ? null : placedPickRefusal(box)),
        // The edit window decides where the marchers start
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [open, box, selection, isolation],
    );
}
