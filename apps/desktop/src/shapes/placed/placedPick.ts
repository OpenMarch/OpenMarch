import { useMemo } from "react";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    startFlagLevelsInEffect,
    useStartFlagKeyStore,
} from "@/stores/StartFlagKeyStore";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import tolgee from "@/global/singletons/Tolgee";
import { queueHistoryAction } from "@/shortcuts/handlers/historyQueue";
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
import { liveTargets } from "./liveBox";
import type { PlacedBox } from "./placedBox";
import { placedOrderChoice } from "./placedOrder";
import { useBoxSelectionStore } from "./boxSelectionStore";

/**
 * Who goes where by hand and Preview on a selected placed shape (09-who-goes-where.md):
 * the marchers come from where they stand at the move's start flag, as Recalculate takes them, and
 * go to their spots in the shape. Each change is saved when made, one undo step each, as the
 * shape's gestures are: a marcher takes a spot and whoever stood there takes the marcher's,
 * so the shape stays full and holes stay holes. Selected on a page that moves into it, the shape
 * shows where its marchers start and their walks, faintly: a press on a start begins picking.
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
 * Where `box`'s members start the move into it, in their order, or null where nobody walks into
 * it here. Worked out once for the shape and the edit window as they are: the pointer asks on
 * every move
 */
function restingStarts(box: PlacedBox): XY[] | null {
    const { selection, isolation } = useTimelineSelectionStore.getState();
    // Where they come from moves with an undo or redo at the start flag too
    const { version } = useTimelineResolverStore.getState();
    if (
        resting?.box !== box ||
        resting.selection !== selection ||
        resting.isolation !== isolation ||
        resting.version !== version
    ) {
        const ids = box.recipe.members.map((m) => m.marcherId);
        resting = {
            box,
            selection,
            isolation,
            version,
            starts: originsAtStart(ids).size > 0 ? startsOf(box, ids) : null,
        };
    }
    return resting.starts;
}

let resting: {
    box: PlacedBox;
    selection: unknown;
    isolation: unknown;
    version: unknown;
    starts: XY[] | null;
} | null = null;

/**
 * Whether `at` is within `reach` of where one of `box`'s members starts the move into it: a press
 * there begins picking by hand (09-who-goes-where.md, 2026-12-05). Never where nobody walks in
 */
export function onPlacedStart(box: PlacedBox, at: XY, reach: number): boolean {
    return (
        restingStarts(box)?.some(
            (p) => Math.hypot(p.x - at.x, p.y - at.y) <= reach,
        ) ?? false
    );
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
            if (![...slots].some(([id, slot]) => before.get(id) !== slot))
                return false;
            host.saveSlots(slots);
            return true;
        },
        // The show's undo: each pair was saved as one step. Queued directly, in order behind any
        // save or undo before it: while picking, the undo key is the session's (`PlacedPickKeys`)
        undo: () => void queueHistoryAction("undo"),
        redo: () => void queueHistoryAction("redo"),
        // Saved By hand with everyone where they stand, one undo step
        hand() {
            if (placedOrderChoice(host.box()) === "hand") return false;
            host.saveSlots(slotsNow());
            return true;
        },
        // Laid out as picking that option on the placed shape lays it out, from where the
        // marchers start the move, but saved By hand: one undo step
        layOut(choice) {
            const field = currentShapeField();
            if (!field) return false;
            const box = host.box();
            const before = slotsNow();
            const { members } = liveTargets(
                box,
                box.params,
                shapeContextFor(field),
                true,
                originsAtStart(ids),
                choice,
            );
            const slots = new Map(members.map((m) => [m.marcherId, m.slot]));
            if (
                placedOrderChoice(box) === "hand" &&
                [...slots].every(([id, slot]) => before.get(id) === slot)
            )
                return false;
            host.saveSlots(slots);
            return true;
        },
    };
}

/**
 * Whether start flag positions draw the selection's paths now: the paths level in effect (the
 * setting, and N held or tapped) isn't Off. The shape is selected, so Selected and All both do
 */
export function startFlagPathsShown(): boolean {
    const levels = startFlagLevelsInEffect(
        useUiSettingsStore.getState().uiSettings.startFlagPositions,
        useStartFlagKeyStore.getState(),
    );
    return levels.paths !== "off";
}

/**
 * The placed shape's drawing with the move into it: where its marchers start (ghosts) and their
 * walks, faintly, while it rests selected (`resting`: no gesture or dragged number has it); the
 * picking over it while picking on it; the marchers walking while its move is previewed. Unchanged
 * where nobody walks into it. At rest the walks are each marcher's previous path, so they follow
 * start flag positions' paths level like everyone else's: Off draws only the starts, which a
 * press begins picking from (owner, 2026-12-19)
 */
export function placedPickDrawing<D extends FieldModeDrawing>(
    drawing: D,
    box: PlacedBox,
    resting = false,
): D {
    const picking = pickSubject()?.about === "placed";
    const t = useMovePreviewStore.getState().t;
    const starts = picking || t !== null || resting ? restingStarts(box) : null;
    if (!picking && t === null && !starts) return drawing;
    const session = usePickStore.getState().session;
    const atRest = !picking && t === null;
    const restWalks = atRest && startFlagPathsShown();
    // The same object for the same drawing, shape and session: the field reads it as a snapshot
    if (
        last?.drawing === drawing &&
        last.box === box &&
        last.starts === starts &&
        last.atRest === atRest &&
        last.restWalks === restWalks &&
        last.session === (picking ? session : null)
    )
        return finish(last.value as D, box, t);
    const ids = box.recipe.members.map((m) => m.marcherId);
    const rings = starts ?? startsOf(box, ids);
    const based = {
        ...drawing,
        rings,
        ringIds: ids,
        // The spots, for picking them; the members stand on them
        ...(picking ? { spots: spotsOf(box) } : {}),
        // At rest, each member's walk from where they start to where they stand in the shape
        ...(restWalks
            ? {
                  walks: box.recipe.members.map((m, i) => ({
                      from: rings[i]!,
                      to: { x: m.x, y: m.y },
                  })),
              }
            : {}),
    };
    const value = picking
        ? pickOverlay(based, ids.length <= SPOT_LABEL_LIMIT)
        : based;
    last = {
        drawing,
        box,
        starts,
        atRest,
        restWalks,
        session: picking ? session : null,
        value,
    };
    return finish(value as D, box, t);
}

let last: {
    drawing: object;
    box: PlacedBox;
    starts: XY[] | null;
    atRest: boolean;
    restWalks: boolean;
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
