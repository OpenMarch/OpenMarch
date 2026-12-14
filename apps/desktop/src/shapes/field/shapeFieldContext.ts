import tolgee from "@/global/singletons/Tolgee";
import type Marcher from "@/global/classes/Marcher";
import { compare as compareMarchers } from "@/global/classes/Marcher";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { getRoundCoordinates2 } from "@/utilities/CoordinateActions";
import type { AssignMarcher } from "../assign";
import type { ShapeContext, XY } from "../types";
import { placedBoxesAt } from "../placed/placedBoxStore";
import { withPlacedOrder } from "../placed/placedOrder";
import { moveCounts, moveStart, originsAtStart } from "./previewContext";
import type { PlacedBox } from "../placed/placedBox";
import type { FieldProperties } from "@openmarch/core";
import { StepSize } from "@/global/classes/StepSize";
import type { ShapeField } from "./shapeField";

export { currentShapeField } from "./shapeField";

/**
 * The field as shape kinds see it. Points snap to the View tab's coordinate rounding, like a
 * marcher drag, unless `snap` is false.
 */
export function shapeContextFor(field: ShapeField, snap = true): ShapeContext {
    const { fieldProperties } = field;
    const { uiSettings } = useUiSettingsStore.getState();
    // The same object for the same field and settings, so work done for it can be known again
    // (`canRecalculate`, #455)
    const last = contexts.get(fieldProperties);
    if (last?.uiSettings === uiSettings && last.snap === snap) return last.ctx;
    const ctx = contextOf(
        fieldProperties,
        snap ? uiSettings : null,
        // Worked out when read: the move's counts change while this object is reused
        moveCounts,
    );
    contexts.set(fieldProperties, { uiSettings, snap, ctx });
    return ctx;
}

const contexts = new WeakMap<
    FieldProperties,
    { uiSettings: unknown; snap: boolean; ctx: ShapeContext }
>();

/**
 * The field as shape kinds see it for an edit that isn't the person's open tool (an agent's
 * `place_shape`): from the field's properties and the move's length in counts (none at Home),
 * never from the screen or the person's timeline. Points aren't snapped: the caller's numbers are
 * exact.
 */
export function shapeContextAt(
    fieldProperties: FieldProperties,
    counts: number | null,
): ShapeContext {
    return contextOf(fieldProperties, null, () => counts);
}

function contextOf(
    fieldProperties: FieldProperties,
    /** The View tab's rounding to snap points to; null leaves them where they are */
    uiSettings:
        | ReturnType<typeof useUiSettingsStore.getState>["uiSettings"]
        | null,
    counts: () => number | null,
): ShapeContext {
    return {
        stepPx: fieldProperties.pixelsPerStep,
        field: { width: fieldProperties.width, height: fieldProperties.height },
        get steps() {
            return stepLimit(fieldProperties, counts());
        },
        snapPoint: (p) => {
            if (!uiSettings) return p;
            const rounded = getRoundCoordinates2({
                coordinate: { xPixels: p.x, yPixels: p.y },
                fieldProperties,
                uiSettings,
            });
            return { x: rounded.xPixels, y: rounded.yPixels };
        },
    };
}

/**
 * The marchers with these ids where the field draws them now (the edit window's arrival), in
 * `ids` order, ranked by drill number, with where each starts the move being edited when that's
 * somewhere else, and each one's place along the placed Line they all stand on, if they do (#528).
 */
export function marchersOnField(
    field: ShapeField,
    ids: readonly number[],
    /** The placed shapes whose Lines give an order: those shown where the marchers stand now */
    lines?: readonly PlacedBox[],
): AssignMarcher[] {
    return assignMarchersOf({
        ids,
        marchers: field.marchers(),
        at: field.drawn(ids),
        from: originsAtStart(ids),
        lines:
            lines ??
            placedBoxesAt(displayedBeat(useTimelineSelectionStore.getState())),
    });
}

/**
 * The marchers with `ids` as who goes where reads them, from what's handed in: where each stands
 * at the moment being edited (`at`; one missing there is left out), where each starts the move
 * (`from`), the show's marchers (for drill numbers and sections) and the placed shapes whose Lines
 * give an order. In `ids` order. The person's open tool reads these from the field
 * (`marchersOnField`); an agent's placement from the show (`place_shape`).
 */
export function assignMarchersOf({
    ids,
    marchers,
    at: where,
    from: origins,
    lines,
}: {
    ids: readonly number[];
    marchers: readonly Marcher[];
    at: ReadonlyMap<number, XY>;
    from: ReadonlyMap<number, XY>;
    lines: readonly PlacedBox[];
}): AssignMarcher[] {
    const byId = new Map(marchers.map((m) => [m.id, m]));
    const present = ids.flatMap((id) => {
        const marcher = byId.get(id);
        const at = where.get(id);
        return marcher && at ? [{ id, marcher, at }] : [];
    });
    const ranked = [...present].sort((a, b) =>
        compareMarchers(a.marcher, b.marcher),
    );
    const rank = new Map(ranked.map((m, i) => [m.id, i]));
    const assigned = present.map((m): AssignMarcher => {
        const { at } = m;
        const from = origins.get(m.id);
        return {
            id: m.id,
            at,
            drillRank: rank.get(m.id)!,
            ...(m.marcher.section ? { section: m.marcher.section } : {}),
            ...(from && Math.hypot(from.x - at.x, from.y - at.y) > 1e-6
                ? { from }
                : {}),
        };
    });
    return withPlacedOrder(assigned, lines);
}

/**
 * A placed shape's members as who goes where reads them when an order is picked on it again
 * (09-who-goes-where.md): where each starts the move, its section, and its place along the placed
 * Line (or which of two) it stands on at the start flag, the same as an open shape reads the
 * marchers it's drawn on. With no move here, no Line gives them an order.
 */
export function placedSources(
    field: ShapeField,
    box: PlacedBox,
): AssignMarcher[] {
    const start = moveStart();
    return marchersOnField(
        field,
        box.recipe.members.map((m) => m.marcherId),
        start === null ? [] : placedBoxesAt(start),
    );
}

/**
 * The biggest step the move allows: the field's step size warning over the move's counts.
 * None at Home, with no move, or with the warning off (a threshold of 0).
 */
function stepLimit(
    fieldProperties: FieldProperties,
    counts: number | null,
): ShapeContext["steps"] {
    const threshold = fieldProperties.stepSizeWarningThresholdInches;
    if (!counts || counts <= 0 || !(threshold > 0)) return undefined;
    return {
        counts,
        // Inches per step over inches per 8-to-5 step, in field units; the 0.5 inch tolerance
        // matches StepSize.exceedsThreshold
        maxPerCount:
            ((threshold + 0.5) / fieldProperties.stepSizeInches) *
            fieldProperties.pixelsPerStep,
        // Five yards over the inches a step may take
        limit: tolgee.t("shapes.field.stepLimit", "{steps} to 5", {
            steps: String(Math.round((180 / threshold) * 10) / 10),
        }),
        describe: (distance) =>
            StepSize.fromDistance({
                marcher_id: -1,
                distance,
                counts,
                fieldProperties,
            }).displayString(),
    };
}
