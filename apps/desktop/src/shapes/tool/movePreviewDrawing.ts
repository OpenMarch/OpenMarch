import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import { drillNumbers, SPOT_LABEL_LIMIT } from "../field/fieldModeBase";
import { useMovePreviewStore } from "./movePreview";
import { useShapeToolStore } from "./shapeToolStore";
import { targetsOf, type ToolState } from "./toolMachine";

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
    // The same object for the same drawing and moment: the field reads it as a snapshot
    if (last?.drawing === drawing && last.t === t) return last.value as D;
    const targets = targetsFor(tool, field);
    const byId = new Map(targets.map((m) => [m.id, m]));
    const ids = drawing.ringIds ?? [];
    const rings = ids.map((id, i) => {
        const m = byId.get(id);
        return m
            ? {
                  x: m.from.x + (m.to.x - m.from.x) * t,
                  y: m.from.y + (m.to.y - m.from.y) * t,
              }
            : drawing.rings![i]!;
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
                      hover: null,
                      picked: [],
                      trail: null,
                  },
              }
            : {}),
    };
    last = { drawing, t, value };
    return value as D;
}

let last: { drawing: object; t: number; value: FieldModeDrawing } | null = null;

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
