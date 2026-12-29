import {
    getRoundCoordinates2,
    roundingLinesOf,
} from "@/utilities/CoordinateActions";
import { nudgeToNextLine, resolveNudgeDistance } from "@/shortcuts/nudge";
import type { UiSettings } from "@/stores/UiSettingsStore";
import type { ShapeField } from "../field/shapeField";
import { useShapeEditorStore } from "../frame/shapeEditorStore";
import type { XY } from "../types";
import type { FieldProperties } from "@openmarch/core";
import { fieldReferenceLines } from "@/field/fieldPlan";
import { LINE_PULL_PX } from "@/field/editor/linePull";
import type { FieldLines, ToolEnv, ToolKind } from "./toolKind";
import { useLastLayoutStore } from "./lastLayout";
import type { Roles } from "@/input/modifierRoles";
import type { NudgeArgs } from "@/shortcuts/definitions";
import { isSnapOn, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { stepRoundingOf, type StepRounding } from "./stepGrid";
import {
    thresholdsFor,
    type PointerKind,
} from "@/field/editor/pointerThresholds";
import { hitRadius as marcherHitRadius } from "@/field/editor/hitTest";

/**
 * How far from a handle a mouse press still takes it, in screen pixels (`pointerThresholds.ts`).
 * The knob's stem is drawn this many lengths long whatever presses (`ToolEnv.stemUnit`); a pen or
 * finger reaches further (`ToolEnv.hitRadius` for its kind).
 */
export const HANDLE_REACH_PX = thresholdsFor("mouse").shapeHandleReach;

/**
 * How near one of the field's lines a box's moving edge must come to land on it, in screen
 * pixels (#425). Kept small so half steps win away from lines; the lab tunes it. A selection of
 * marchers reaches as far (`linePull.ts`).
 */
export const EDGE_PULL_PX = LINE_PULL_PX;

/** The field's lines, worked out once per field */
const linesByField = new WeakMap<FieldProperties, FieldLines>();
const fieldLinesOf = (fieldProperties: FieldProperties): FieldLines => {
    let lines = linesByField.get(fieldProperties);
    if (!lines) {
        lines = fieldReferenceLines(fieldProperties);
        linesByField.set(fieldProperties, lines);
    }
    return lines;
};

/**
 * The rounding a shape's spots stand on: Coordinate Rounding's step size and offset on each axis
 * that has one, else half steps from where the drawn step grid starts
 */
function gridRounding(
    rounding: UiSettings["coordinateRounding"],
    set: StepRounding | undefined,
): NonNullable<UiSettings["coordinateRounding"]> {
    return {
        ...(set?.x
            ? {
                  nearestXSteps: rounding?.nearestXSteps,
                  referencePointX: rounding?.referencePointX,
              }
            : { nearestXSteps: 0.5 }),
        ...(set?.y
            ? {
                  nearestYSteps: rounding?.nearestYSteps,
                  referencePointY: rounding?.referencePointY,
              }
            : { nearestYSteps: 0.5 }),
    };
}

/** The lines that pull: none on an axis Coordinate Rounding decides, as for dragged marchers */
const pullingLines = (
    lines: FieldLines,
    rounding: StepRounding | undefined,
): FieldLines =>
    rounding
        ? {
              x: rounding.x ? [] : lines.x,
              y: rounding.y ? [] : lines.y,
          }
        : lines;

/** No role held: what a change from outside a drag (a menu, a button, a typed number) reads */
export const NO_ROLES: Roles = {
    fine: false,
    constrain: false,
    fromCenter: false,
};

/**
 * The tool's view of the field for one pointer event, with the roles held then (version A,
 * docs/timeline/research/shapes/modifier-roles.md). `snapOn` is the Snap toggle, read from the
 * settings when the env is made unless given, so a change mid-drag applies on the next move. A
 * dragged pivot snaps to every marcher drawn, and to `spots` (an open shape's, where its marchers
 * will stand). `kind` is what presses: a pen or finger reaches handles from further away, and
 * that reach gives way to a move on a marcher or on the shape (`marcherReach`, tablet 1.4); it
 * drags them keeping its offset from the press (#873). A mouse when absent. The grid is
 * Coordinate Rounding's (`rounding`, the settings' unless given; null for half steps).
 */
export function toolEnvFor(
    field: ShapeField,
    roles: Roles = NO_ROLES,
    {
        snapOn = isSnapOn(),
        spots,
        kind = "mouse",
        rounding = useUiSettingsStore.getState().uiSettings.coordinateRounding,
    }: {
        snapOn?: boolean;
        rounding?: UiSettings["coordinateRounding"] | null;
        spots?: () => readonly XY[];
        kind?: PointerKind;
    } = {},
): ToolEnv {
    const { fieldProperties } = field;
    const editor = useShapeEditorStore.getState();
    // fine is off the half-step ladder and still pulled onto the field's lines (owner on #453); the
    // Snap toggle off snaps nothing
    const snap = snapOn && !roles.fine;
    const stepRounding = stepRoundingOf(
        rounding ?? undefined,
        fieldProperties.pixelsPerStep,
    );
    const onGrid = {
        coordinateRounding: gridRounding(rounding ?? undefined, stepRounding),
    };
    const allLines = fieldLinesOf(fieldProperties);
    return {
        stepPx: fieldProperties.pixelsPerStep,
        snap,
        pull: snapOn,
        fine: roles.fine,
        constrain: roles.constrain,
        fromCenter: roles.fromCenter,
        gridSnap: (p) => {
            if (!snap) return p;
            const r = getRoundCoordinates2({
                coordinate: { xPixels: p.x, yPixels: p.y },
                fieldProperties,
                uiSettings: onGrid,
            });
            return { x: r.xPixels, y: r.yPixels };
        },
        ...(stepRounding ? { rounding: stepRounding } : {}),
        hitRadius: thresholdsFor(kind).shapeHandleReach / (field.zoom() || 1),
        stemUnit: HANDLE_REACH_PX / (field.zoom() || 1),
        marcherReach:
            kind === "mouse"
                ? undefined
                : marcherHitRadius(field.zoom() || 1, kind),
        keepGrab: kind !== "mouse",
        zoom: field.zoom() || 1,
        kind,
        // fine is off the grid, so there the lines pull again
        fieldLines: snap ? pullingLines(allLines, stepRounding) : allLines,
        allLines,
        pullRadius: EDGE_PULL_PX / (field.zoom() || 1),
        // constrain flips the box's ratio lock for the drag: one idea, not two (modifier roles, 2)
        ratioLocked: editor.ratioLocked !== roles.constrain,
        sizesLocked: editor.sizesLocked !== roles.constrain,
        layout: useLastLayoutStore.getState().family,
        pivotSnaps: () => [
            ...field.drawn(field.marchers().map((m) => m.id)).values(),
            ...(spots?.() ?? []),
        ],
        marcherSnaps: () => [
            ...field.drawn(field.marchers().map((m) => m.id)).values(),
        ],
    };
}

/**
 * The env a keyboard nudge moves a shape with: the Fine and Tenth nudges are `fine`, the Free ones
 * move with snapping off, as the Snap toggle does; with the toggle off, none snaps
 */
export function nudgeEnvFor(
    field: ShapeField,
    nudge: Pick<NudgeArgs, "step" | "snap">,
): ToolEnv {
    const fine =
        !nudge.snap && (nudge.step === "quarter" || nudge.step === "tenth");
    return toolEnvFor(
        field,
        { ...NO_ROLES, fine },
        { snapOn: isSnapOn() && (nudge.snap || fine) },
    );
}

const NUDGE_DIRECTIONS = {
    up: { x: 0, y: -1 },
    down: { x: 0, y: 1 },
    left: { x: -1, y: 0 },
    right: { x: 1, y: 0 },
} as const;

/**
 * The points of a shape an arrow key takes on to the next line: its kind's `snapPoints`, or, for a
 * circle, which has none since a drag moves it on the grid alone, its edges and center
 */
export function nudgePointsOf<P>(
    kind: Pick<ToolKind<P>, "snapPoints" | "frameOf">,
    params: P,
    n: number,
): readonly XY[] {
    if (kind.snapPoints) return kind.snapPoints(params, n);
    const { center, halfWidth, halfDepth, rotation } = kind.frameOf(params, n);
    const [cos, sin] = [Math.cos(rotation), Math.sin(rotation)];
    // How far an ellipse turned by `rotation` reaches each way
    const x = Math.hypot(halfWidth * cos, halfDepth * sin);
    const y = Math.hypot(halfWidth * sin, halfDepth * cos);
    return [
        { x: center.x - x, y: center.y },
        { x: center.x + x, y: center.y },
        { x: center.x, y: center.y - y },
        { x: center.x, y: center.y + y },
        center,
    ];
}

/**
 * How a keyboard nudge moves a shape: by how much, in field units, and the env to move it with.
 * With Coordinate Rounding's Lines option on the nudge's axis, the plain arrow moves it on to the
 * next line or half line, the first that one of `points` ({@link nudgePointsOf}: the shape's
 * corners and center) reaches, exactly, as it moves marchers (`nudgeToNextLine`); otherwise by the
 * nudge's steps ({@link nudgeEnvFor}). With Coordinate Rounding on, to a step size or to Lines on
 * either axis, only the arrow's axis snaps, as for marchers: a shape off the grid the other way
 * stays where it is that way.
 */
export function shapeNudge(
    field: ShapeField,
    nudge: NudgeArgs,
    rounding: UiSettings["coordinateRounding"],
    points: readonly XY[],
): { delta: XY; env: ToolEnv } {
    const { fieldProperties } = field;
    const both = nudgeEnvFor(field, nudge);
    const vertical = nudge.direction === "up" || nudge.direction === "down";
    const roundingOn =
        both.rounding !== undefined ||
        rounding?.toLinesX === true ||
        rounding?.toLinesY === true;
    const env: ToolEnv = roundingOn
        ? {
              ...both,
              gridSnap: (p) => {
                  const on = both.gridSnap(p);
                  return vertical ? { x: p.x, y: on.y } : { x: on.x, y: p.y };
              },
          }
        : both;
    const toLine = nudgeToNextLine(
        { ...nudge, snap: nudge.snap && isSnapOn() },
        rounding,
        points,
        roundingLinesOf(fieldProperties),
        fieldProperties.pixelsPerStep,
    );
    const px =
        (toLine ?? resolveNudgeDistance(nudge, rounding)) *
        fieldProperties.pixelsPerStep;
    const d = NUDGE_DIRECTIONS[nudge.direction];
    return {
        delta: { x: d.x * px, y: d.y * px },
        // On a line exactly: the grid would round it off one that isn't on it (a hash)
        // Lines and arcs move by `gridSnap` whatever `snap` says, so neither snaps
        env:
            toLine === null ? env : { ...env, snap: false, gridSnap: (p) => p },
    };
}
