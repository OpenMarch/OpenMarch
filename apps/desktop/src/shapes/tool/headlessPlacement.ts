import type { AssignMarcher, OrderChoice } from "../assign";
import type { ShapeContext, ShapeIssueCode, XY } from "../types";
import { validateSlots, validateStepSizes } from "../validate";
import { placementOf, type ShapePlacement } from "./shapePlacement";
import type { AnyToolKind } from "./toolKind";
import { openDrawn, setOrder, slotsOf, targetsOf } from "./toolMachine";

/**
 * A shape placed without the person's open tool (an agent's `place_shape`, fork #1600): the same
 * host functions the tool runs, fed what it would read from the screen. The shape opens already
 * drawn (`openDrawn`, as a paste does), so who goes where is worked out on its spots exactly as
 * the open tool works it out after a draw, and `placementOf` makes the recipe and members the
 * tool's Place writes. Pure: the caller reads the show and writes (`writePlacementIn`).
 */

/** Where one member walks: from where it starts the move to its spot */
export interface ShapeWalk {
    readonly id: number;
    readonly from: XY;
    readonly to: XY;
    readonly slot: number;
}

export interface PlannedShape {
    readonly placement: ShapePlacement;
    readonly walks: readonly ShapeWalk[];
    /** What the shape tool's checks find, by the marchers they're about */
    readonly issues: readonly {
        readonly code: ShapeIssueCode;
        readonly marcherIds: readonly number[];
    }[];
}

/**
 * `params` of `kind` placed on `marchers` (as who goes where reads them, `assignMarchersOf`),
 * with the tool's own checks; null when there's nothing to place (no marchers). `order` is picked
 * from the Who goes where menu once it's open; left out, the tool's own first choice.
 */
export function planShape(
    kind: AnyToolKind,
    params: unknown,
    marchers: readonly AssignMarcher[],
    ctx: ShapeContext,
    order?: OrderChoice,
): PlannedShape | null {
    if (marchers.length === 0) return null;
    const opened = openDrawn(kind, marchers, params, ctx);
    const tool = order === undefined ? opened : setOrder(opened, order, ctx);
    const placement = placementOf(tool, ctx);
    if (!placement) return null;
    const walks = targetsOf(tool, ctx);
    const bySlot = new Map(walks.map((w) => [w.slot, w.id]));
    const issues = [
        ...validateSlots(slotsOf(tool, ctx), ctx),
        ...validateStepSizes(
            walks,
            walks.map((w) => w.slot),
            ctx,
        ),
    ].flatMap((issue) =>
        issue.code
            ? [
                  {
                      code: issue.code,
                      marcherIds: [
                          ...new Set(
                              (issue.slots ?? []).flatMap((slot) => {
                                  const id = bySlot.get(slot);
                                  return id === undefined ? [] : [id];
                              }),
                          ),
                      ].sort((a, b) => a - b),
                  },
              ]
            : [],
    );
    return { placement, walks, issues };
}
