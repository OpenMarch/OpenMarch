import { describe, expect, it } from "vitest";
import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { drillChartEdges } from "../drillChartEdges";
import type { DrillChartDot } from "../drillChartSvg";
import type { DrillChartProp } from "../drillChartProps";

const field = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const { width, height } = field;
const PLAIN = { left: 40, right: 40, top: 40, bottom: 40 };

const dot = (
    x: number,
    y: number,
    more: Partial<DrillChartDot> = {},
): DrillChartDot => ({
    marcherId: 1,
    label: "T1",
    x,
    y,
    appearances: [],
    ...more,
});
const prop = (points: { x: number; y: number }[]): DrillChartProp => ({
    marcherId: 2,
    points,
    closed: true,
    silhouettes: null,
    color: null,
    label: "",
    center: points[0]!,
});
const edges = (dots: DrillChartDot[], props: DrillChartProp[] = []) =>
    drillChartEdges({ fieldProperties: field, pages: [{ dots, props }] });

describe("drillChartEdges", () => {
    it("shows 40 px past the field when everyone is on it", () => {
        expect(edges([dot(0, 0), dot(width, height)])).toEqual(PLAIN);
    });

    it("grows only the side a performer stands past", () => {
        const { bottom, ...others } = edges([dot(600, height + 90)]);
        expect(bottom).toBeCloseTo(108);
        expect({ ...others, bottom: 40 }).toEqual(PLAIN);
    });

    it("grows both sides alike, so the field stays centered", () => {
        const { left, right } = edges([dot(-80, 300)]);
        expect(left).toBe(98);
        expect(right).toBe(left);
    });

    it("fits the whole of a prop, not only its middle", () => {
        expect(
            edges(
                [],
                [
                    prop([
                        { x: 500, y: -100 },
                        { x: 600, y: 20 },
                        { x: 400, y: 20 },
                    ]),
                ],
            ).top,
        ).toBe(107);
    });

    it("shows a prop that crosses the reach up to it, and gives its name some room", () => {
        const across = prop([
            { x: 500, y: height - 20 },
            { x: 600, y: height + 900 },
        ]);
        expect(edges([], [across]).bottom).toBeGreaterThan(200);
        const named = prop([{ x: 20, y: 300 }]);
        expect(
            edges([], [{ ...named, label: "N".repeat(300) }]).left,
        ).toBeLessThanOrEqual(120);
    });

    it("fits the page that needs the most", () => {
        expect(
            drillChartEdges({
                fieldProperties: field,
                pages: [90, 60, 0].map((past) => ({
                    dots: [dot(600, height + past)],
                    props: [],
                })),
            }).bottom,
        ).toBeCloseTo(108);
    });

    it("ignores a performer the chart doesn't draw", () => {
        expect(edges([dot(600, height + 90, { offField: true })])).toEqual(
            PLAIN,
        );
        expect(
            edges([
                dot(600, height + 90, {
                    appearances: [{ visible: false, label_visible: false }],
                }),
            ]),
        ).toEqual(PLAIN);
    });

    it("doesn't shrink the field for someone parked too far away to show", () => {
        expect(edges([dot(600, height * 5), dot(-9999, 300)])).toEqual(PLAIN);
    });

    it("gives a line's name room beside the field, but not without end", () => {
        const named = (shortName: string) => {
            const [first, ...others] = field.yCheckpoints;
            return drillChartEdges({
                fieldProperties: new FieldProperties({
                    ...field,
                    yCheckpoints: [
                        { ...first!, terseName: shortName, visible: true },
                        ...others,
                    ],
                }),
            }).left;
        };
        expect(named("WWWW")).toBeGreaterThanOrEqual(86);
        expect(named("W".repeat(100))).toBe(120);
    });

    it("leaves room for the audience mark from the performers' side", () => {
        expect(
            drillChartEdges({ fieldProperties: field, viewFrom: "performer" })
                .top,
        ).toBeGreaterThan(40);
    });
});
