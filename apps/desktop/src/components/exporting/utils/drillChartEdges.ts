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
 * How far past the field a chart looks for performers and props: a share of the field's size, but at
 * least this far, as a front ensemble stands as far from an indoor floor as from a football field.
 * One parked farther away is left out instead of shrinking the field on every chart.
 */
const REACH_SHARE = 0.25;
const LEAST_REACH = 200;
/** The most room a name gets, a line's beside the field or a prop's: they can be any length */
const MOST_LABEL_EDGE = 120;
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
        (width, char) =>
            width +
            (/[MWm]/.test(char)
                ? 0.95
                : /[\p{Lu}\p{N}w]/u.test(char)
                  ? 0.75
                  : 0.6),
        0,
    ) * label.fontSize;

/** The room the labels beside the field need, the same on both sides */
function labelEdge(fieldProperties: FieldProperties): number {
    const { texts, width } = planField2d(fieldProperties, {
        gridLines: false,
        halfLines: false,
    });
    const needed = Math.max(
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
    return Math.min(needed, MOST_LABEL_EDGE);
}

/** A courier label's half width: every character is 0.6 em */
const halfLabel = (label: string) =>
    Math.min(
        (label.length * 0.6 * MARCHER_LABEL_FONT_SIZE) / 2,
        MOST_LABEL_EDGE,
    );

/**
 * The edges that fit the field's labels and the performers and props of every page, so all of an
 * export's charts share one scale. The sides are equal, which keeps the field centered. An individual
 * chart's path isn't measured: one that bows past where its marcher starts and ends can be cut off.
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
    const reachX = Math.max(width * REACH_SHARE, LEAST_REACH);
    const reachY = Math.max(height * REACH_SHARE, LEAST_REACH);
    let side = 0;
    let top = 0;
    let bottom = 0;
    const inReach = ({ x, y }: { x: number; y: number }) =>
        x >= -reachX &&
        x <= width + reachX &&
        y >= -reachY &&
        y <= height + reachY;
    const fit = (x: number, y: number, dx: number, up: number, down = up) => {
        side = Math.max(side, dx - x, x + dx - width);
        top = Math.max(top, up - y);
        bottom = Math.max(bottom, y + down - height);
    };
    for (const { dots, props } of pages) {
        for (const dot of dots) {
            if (dot.offField || !inReach(dot)) continue;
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
            if (!inReach(prop.center)) continue;
            // One that crosses the reach shows up to it
            for (const ring of prop.silhouettes ?? [prop.points])
                for (const { x, y } of ring)
                    fit(
                        Math.min(Math.max(x, -reachX), width + reachX),
                        Math.min(Math.max(y, -reachY), height + reachY),
                        1,
                        1,
                    );
            if (prop.label)
                fit(
                    prop.center.x,
                    prop.center.y,
                    halfLabel(prop.label),
                    MARCHER_LABEL_FONT_SIZE / 2,
                );
        }
    }
    const sides = Math.max(labelEdge(fieldProperties), side + PADDING);
    return {
        left: sides,
        right: sides,
        top: Math.max(
            LEAST_EDGE,
            top + PADDING,
            // The audience mark is there from the performers' side
            viewFrom === "performer"
                ? audienceMarkReach(fieldProperties) + 8
                : 0,
        ),
        bottom: Math.max(LEAST_EDGE, bottom + PADDING),
    };
}
