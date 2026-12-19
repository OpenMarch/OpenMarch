import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import { drillNumbers, SPOT_LABEL_LIMIT } from "../field/fieldModeBase";
import { useMovePreviewStore } from "./movePreview";
import { useShapeToolStore } from "./shapeToolStore";
import { targetsOf, type ToolState } from "./toolMachine";
import type { XY } from "../types";

/**
 * The open shape's drawing while its move is previewed (`movePreview`): each marcher, in its own
 * look, part way from where it starts to its spot, named while the spots would be, in place of
 * the still ghosts. What's about picking (numbers, names at the starts, walks) steps aside.
 */
export function withMovePreview<D extends FieldModeDrawing | null>(
    drawing: D,
): D {
    const t = useMovePreviewStore.getState().t;
    const tool = useShapeToolStore.getState().tool;
    const field = currentShapeField();
    if (!drawing || t === null || !tool || tool.params === null || !field)
        return drawing;
    return previewDrawing(drawing, t, () => targetsFor(tool, field));
}

/**
 * A marcher's walk in the move: where it starts and where it ends, and where playback has it at
 * the moment previewed (`at`) when the move is saved: along its pathway, a Follow trail or an arc
 * (#1106). Without `at` it walks straight from `from` to `to`, as a move not yet placed would.
 */
export interface PreviewMove {
    readonly id: number;
    readonly from: XY;
    readonly to: XY;
    readonly at?: XY;
}

/**
 * `drawing` part way (`t`, 0 to 1) through the move `moves` gives: each marcher at `ringIds`,
 * drawn solid in its own look where `rings` would hold its still ghost. The open shape's and a
 * placed shape's (09-who-goes-where.md) alike.
 */
export function previewDrawing<D extends FieldModeDrawing>(
    drawing: D,
    t: number,
    moves: (t: number) => readonly PreviewMove[],
): D {
    const field = currentShapeField();
    if (!field) return drawing;
    // The same object for the same drawing and moment: the field reads it as a snapshot
    // A save landing changes where playback has them, so the timeline's version counts too
    const { version } = useTimelineResolverStore.getState();
    if (last?.drawing === drawing && last.t === t && last.version === version)
        return last.value as D;
    const byId = new Map(moves(t).map((m) => [m.id, m]));
    const ids = drawing.ringIds ?? [];
    const rings = ids.map((id, i) => {
        const m = byId.get(id);
        if (!m) return drawing.rings![i]!;
        return (
            m.at ?? {
                x: m.from.x + (m.to.x - m.from.x) * t,
                y: m.from.y + (m.to.y - m.from.y) * t,
            }
        );
    });
    const names = drillNumbers(field);
    const value = {
        ...drawing,
        movePreview: true,
        rings,
        labels:
            ids.length <= SPOT_LABEL_LIMIT
                ? ids.map((id, i) => ({
                      at: rings[i]!,
                      text: names.get(id) ?? "",
                  }))
                : [],
        walks: [],
        ...(drawing.pick
            ? {
                  pick: {
                      ...drawing.pick,
                      names: [],
                      marks: [],
                      flash: [],
                      paired: [],
                      hover: null,
                      lines: [],
                      trail: null,
                  },
              }
            : {}),
    };
    last = { drawing, t, version, value };
    return value as D;
}

let last: {
    drawing: object;
    t: number;
    version: number;
    value: FieldModeDrawing;
} | null = null;

/** Who goes where, worked out once per tool state while it plays */
let cached: { tool: ToolState; targets: ReturnType<typeof targetsOf> } | null =
    null;
function targetsFor(
    tool: ToolState,
    field: NonNullable<ReturnType<typeof currentShapeField>>,
) {
    if (cached?.tool !== tool)
        cached = { tool, targets: targetsOf(tool, shapeContextFor(field)) };
    return cached.targets;
}
