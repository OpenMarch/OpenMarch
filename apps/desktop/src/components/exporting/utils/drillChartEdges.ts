import type { FieldProperties } from "@openmarch/core";
import { resolveMarcherLook } from "@/entity-components/appearance";
import {
    audienceMarkReach,
    planField2d,
    type FieldPlanText,
} from "@/field/fieldPlan";
import type { FieldViewFrom } from "@/field/fieldViewFrom";
import {
    DOT_RADIUS,
    MARCHER_LABEL_FONT_SIZE,
    type DrillChartDot,
} from "./drillChartSvg";
import type { DrillChartProp } from "./drillChartProps";

/** How far a chart shows past each side of the field, in field pixels. */
export interface DrillChartEdges {
    left: number;
    right: number;
    top: number;
    bottom: number;
}

/** What every chart shows past the field, whoever stands there */
const LEAST_EDGE = 40;
/**
 * The most a chart grows for performers and props, as a share of the field's size, so one parked
 * far away doesn't shrink the field to nothing. What's farther out is cut off.
 */
const MOST_SHARE = 0.25;
/** Room past the outermost mark */
const PADDING = 6;
/** The rings around a marcher's previous and next spots reach farther than its dot */
const RING_RADIUS = 12;

/**
 * About how wide a field label prints, a little generous: the export can't measure the PDF's font
 * where the SVG is made.
 */
const labelWidth = (label: FieldPlanText) =>
    [...label.text].reduce(
        (width, char) => width + (/[\p{Lu}\p{N}mw]/u.test(char) ? 0.75 : 0.6),
        0,
    ) * label.fontSize;

/** The room the labels beside the field need, the same on both sides */
function labelEdge(fieldProperties: FieldProperties): number {
    const { texts, width } = planField2d(fieldProperties, {
        gridLines: false,
        halfLines: false,
    });
    return Math.max(
        LEAST_EDGE,
        ...texts
            .filter((label) => label.role === "checkpointLabel")
            .map((label) => {
                const wide = labelWidth(label);
                const from =
                    label.anchor === "end"
                        ? label.x - wide
                        : label.anchor === "middle"
                          ? label.x - wide / 2
                          : label.x;
                return Math.max(-from, from + wide - width);
            }),
    );
}

/** A courier label's half width: every character is 0.6 em */
const halfLabel = (label: string) =>
    (label.length * 0.6 * MARCHER_LABEL_FONT_SIZE) / 2;

/**
 * The edges that fit the field's labels and the performers and props of every page, so all of an
 * export's charts share one scale. The sides are equal, which keeps the field centered.
 */
export function drillChartEdges({
    fieldProperties,
    viewFrom = "audience",
    pages = [],
}: {
    fieldProperties: FieldProperties;
    viewFrom?: FieldViewFrom;
    /** What each page draws, seen from `viewFrom` */
    pages?: readonly {
        dots: readonly DrillChartDot[];
        props: readonly DrillChartProp[];
    }[];
}): DrillChartEdges {
    const { width, height, theme } = fieldProperties;
    let side = 0;
    let top = 0;
    let bottom = 0;
    const fit = (x: number, y: number, dx: number, up: number, down = up) => {
        side = Math.max(side, dx - x, x + dx - width);
        top = Math.max(top, up - y);
        bottom = Math.max(bottom, y + down - height);
    };
    for (const { dots, props } of pages) {
        for (const dot of dots) {
            if (dot.offField) continue;
            const look = resolveMarcherLook(dot.appearances, theme);
            if (look.visible) fit(dot.x, dot.y, RING_RADIUS, RING_RADIUS);
            if (look.labelVisible)
                fit(
                    dot.x,
                    dot.y,
                    halfLabel(dot.label),
                    DOT_RADIUS * 2.2 + MARCHER_LABEL_FONT_SIZE / 2,
                    0,
                );
        }
        for (const prop of props) {
            for (const ring of prop.silhouettes ?? [prop.points])
                for (const point of ring) fit(point.x, point.y, 1, 1);
            if (prop.label)
                fit(
                    prop.center.x,
                    prop.center.y,
                    halfLabel(prop.label),
                    MARCHER_LABEL_FONT_SIZE / 2,
                );
        }
    }
    const room = (reach: number, size: number) =>
        reach > 0 ? Math.min(reach + PADDING, size * MOST_SHARE) : 0;
    const sides = Math.max(labelEdge(fieldProperties), room(side, width));
    return {
        left: sides,
        right: sides,
        top: Math.max(
            LEAST_EDGE,
            room(top, height),
            // The audience mark is there from the performers' side
            viewFrom === "performer"
                ? audienceMarkReach(fieldProperties) + 8
                : 0,
        ),
        bottom: Math.max(LEAST_EDGE, room(bottom, height)),
    };
}
