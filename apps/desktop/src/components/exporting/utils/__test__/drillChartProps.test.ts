import { describe, expect, it } from "vitest";
import type { GeometryChange } from "@openmarch/core";
import {
    generateMarchers,
    generateTimingObjects,
} from "@/__mocks__/generators";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { PIXELS_PER_METER } from "@/items/itemOutlines";
import type { PropTurnAt } from "@/items/propTurns";
import { pageEndBeat } from "@/timeline/pageEndBeat";
import { drillChartProps, type DrillChartItems } from "../drillChartProps";
import { generateDrillChartExportSVGs } from "../svg-generator";
import { drillChartEdges } from "../drillChartEdges";
import { drillChartSvg, fieldSvg, propSvg } from "../drillChartSvg";
import { loadPitPlans } from "@/view3d/core/pit/pitPlan";
import { ITEM_FILL_ALPHA } from "@/field/three/itemsPlan";
import PDFDocument from "pdfkit";
// @ts-expect-error - svg-to-pdfkit has no types
import SVGtoPDF from "svg-to-pdfkit";
import { pagePositionMapFromRows } from "../exportPagePositions";
import { generatePagePositions } from "../../__test__/pagePositions";

/** Prop 10, a 4 × 2 m rectangle made on beat 0 */
const change = (patch: Partial<GeometryChange> = {}): GeometryChange => ({
    beat: 0,
    outlineType: "rectangle",
    width: 4,
    depth: 2,
    height: 0,
    rotation: 0,
    customOutline: null,
    transitionLength: 1,
    rollsOut: false,
    leadingEdge: null,
    ...patch,
});

const items = (
    patch: Partial<DrillChartItems["data"]> = {},
    labels: ReadonlyMap<number, string> = new Map(),
): DrillChartItems => ({
    data: {
        itemIds: new Set([10]),
        changes: new Map([[10, [change()]]]),
        hidden: new Set(),
        ...patch,
    },
    labels,
});

const positions = { 10: { x: 100, y: 50 } };
const same = <T>(point: T) => point;

const span = (points: readonly { x: number; y: number }[]) => ({
    width:
        Math.max(...points.map((p) => p.x)) -
        Math.min(...points.map((p) => p.x)),
    depth:
        Math.max(...points.map((p) => p.y)) -
        Math.min(...points.map((p) => p.y)),
});

describe("drillChartProps (#1589)", () => {
    it("draws a prop's Outline at its size, around where the page has it", () => {
        const [prop] = drillChartProps({
            items: items(),
            positions,
            beat: 1,
            seen: same,
            offField: () => false,
        });
        expect(prop!.marcherId).toBe(10);
        expect(prop!.closed).toBe(true);
        expect(prop!.center).toEqual({ x: 100, y: 50 });
        const { width, depth } = span(prop!.points);
        expect(width).toBeCloseTo(4 * PIXELS_PER_METER);
        expect(depth).toBeCloseTo(2 * PIXELS_PER_METER);
    });

    it("turns a prop by its Facing", () => {
        const turnAt = Object.assign(() => -90, {}) as PropTurnAt;
        const [prop] = drillChartProps({
            items: items({ turns: new Map([[10, turnAt]]) }),
            positions,
            beat: 1,
            seen: same,
            offField: () => false,
        });
        const { width, depth } = span(prop!.points);
        expect(width).toBeCloseTo(2 * PIXELS_PER_METER);
        expect(depth).toBeCloseTo(4 * PIXELS_PER_METER);
    });

    it("leaves out a prop that's hidden, off the field or has no position on the page", () => {
        const at = (data: Partial<DrillChartItems["data"]>, off = false) =>
            drillChartProps({
                items: items(data),
                positions,
                beat: 1,
                seen: same,
                offField: () => off,
            });
        expect(at({ hidden: new Set([10]) })).toEqual([]);
        expect(at({}, true)).toEqual([]);
        expect(
            drillChartProps({
                items: items(),
                positions: {},
                beat: 1,
                seen: same,
                offField: () => false,
            }),
        ).toEqual([]);
    });

    it("draws every corner and the label's spot as the chart's side sees them", () => {
        const turned = (p: { x: number; y: number }) => ({
            x: 1000 - p.x,
            y: 500 - p.y,
        });
        const [front] = drillChartProps({
            items: items(),
            positions,
            beat: 1,
            seen: same,
            offField: () => false,
        });
        const [back] = drillChartProps({
            items: items(),
            positions,
            beat: 1,
            seen: turned,
            offField: () => false,
        });
        expect(back!.points).toEqual(front!.points.map(turned));
        expect(back!.center).toEqual({ x: 900, y: 450 });
    });

    it("keeps the prop's color and its label as on the field", () => {
        const [prop] = drillChartProps({
            items: items(
                { colors: new Map([[10, { r: 255, g: 0, b: 0, a: 1 }]]) },
                new Map([[10, "Riser"]]),
            ),
            positions,
            beat: 1,
            seen: same,
            offField: () => false,
        });
        expect(prop!.color).toEqual({ r: 255, g: 0, b: 0, a: 1 });
        expect(prop!.label).toBe("Riser");
    });
});

describe("generateDrillChartExportSVGs with props (#1589)", () => {
    it("draws the props on the overview and on every individual chart", async () => {
        const marchers = generateMarchers({ numberOfMarchers: 2, seed: 5 });
        const timingObjects = generateTimingObjects({
            numberOfBeats: 16,
            seed: 5,
        });
        const pages = timingObjects.pages.slice(0, 2);
        const fieldProperties =
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
        const marcherPagesMap = pagePositionMapFromRows(
            generatePagePositions({
                marchers,
                pages,
                fieldProperties,
                seed: 5,
            }),
        );
        // The prop stands at (300, 200) on both pages
        for (const page of pages)
            marcherPagesMap.marcherPagesByPage[page.id]![10] = {
                marcher_id: 10,
                page_id: page.id,
                x: 300,
                y: 200,
            } as never;
        const args = {
            marchers,
            marcherPagesMap,
            sortedPages: pages,
            fieldProperties,
            gridLines: false,
            halfLines: false,
            items: items({}, new Map([[10, "Riser"]])),
            // Off the field from the second page's end
            offFieldAt: (id: number, beat: number) =>
                id === 10 && beat >= pageEndBeat(pages[1]!),
        };
        const prop = 'data-prop-id="10"';

        const overview = await generateDrillChartExportSVGs({
            ...args,
            individualCharts: false,
        });
        expect(overview.SVGs[0]![0]).toContain(prop);
        expect(overview.SVGs[0]![0]).toContain(">Riser<");
        // Under the dots: drawn before the first one
        expect(overview.SVGs[0]![0]!.indexOf(prop)).toBeLessThan(
            overview.SVGs[0]![0]!.indexOf("data-marcher-id"),
        );
        expect(overview.SVGs[0]![1]).not.toContain(prop);

        const individual = await generateDrillChartExportSVGs({
            ...args,
            individualCharts: true,
        });
        for (const charts of individual.SVGs) expect(charts[0]).toContain(prop);
    });
});

describe("drill chart props drawn as the field draws them (#1589)", () => {
    const theme =
        FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES.theme;
    const drawn = (data: Partial<DrillChartItems["data"]>) =>
        drillChartProps({
            items: items(data),
            positions,
            beat: 1,
            seen: same,
            offField: () => false,
        });

    it("draws equipment with a built-in model as the model's silhouette, in its color when it has one", async () => {
        await loadPitPlans();
        const [marimba] = drawn({
            models: new Map([[10, "pit/marimba-5.0"]]),
            colors: new Map([[10, { r: 0, g: 0, b: 255, a: 1 }]]),
        });
        expect(marimba!.silhouettes?.length).toBeGreaterThan(0);
        const svg = propSvg(marimba!, theme);
        expect(svg.match(/<polygon /g)).toHaveLength(
            marimba!.silhouettes!.length,
        );
        expect(svg).toContain('fill="rgb(0,0,255)" fill-opacity="0.6"');
    });

    /** Prop 10 as an open freehand line */
    const LINE = new Map([
        [
            10,
            [
                change({
                    outlineType: "freehand",
                    customOutline: {
                        points: [
                            { x: -0.5, y: 0 },
                            { x: 0, y: -0.5 },
                            { x: 0.5, y: 0 },
                        ],
                        closed: false,
                    },
                }),
            ],
        ],
    ]);

    it("draws a line prop along its path, filled as the field fills it", () => {
        const [line] = drawn({ changes: LINE });
        expect(line!.closed).toBe(false);
        const svg = propSvg(line!, theme);
        expect(svg).toContain("<polyline ");
        expect(svg).not.toContain("<polygon ");
        expect(svg).toContain(`fill-opacity="${ITEM_FILL_ALPHA}"`);
    });

    /** The chart's PDF page, as export-service.ts draws it, and the warnings on the way */
    const pdfPage = async (props: ReturnType<typeof drawn>) => {
        const fieldProperties =
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
        const svg = drillChartSvg({
            fieldProperties,
            field: fieldSvg(fieldProperties, {
                gridLines: false,
                halfLines: false,
            }),
            dots: [],
            props,
            edges: drillChartEdges({ fieldProperties }),
        });
        const warnings: string[] = [];
        const doc = new PDFDocument({
            size: "LETTER",
            layout: "landscape",
            compress: false,
        });
        const chunks: Buffer[] = [];
        doc.on("data", (chunk: Buffer) => chunks.push(chunk));
        SVGtoPDF(doc, svg, 30, 65, {
            width: 732,
            height: 425,
            preserveAspectRatio: "xMidYMid meet",
            warningCallback: (warning: string) => warnings.push(warning),
        });
        const ended = new Promise((resolve) => doc.on("end", resolve));
        doc.end();
        await ended;
        return { content: Buffer.concat(chunks).toString("latin1"), warnings };
    };

    it("turns into a PDF page without warnings, with each kind of prop drawn on it", async () => {
        await loadPitPlans();
        // A red rectangle, a pure blue line and a marimba in pure green: colors nothing else uses
        const props = [
            ...drawn({ colors: new Map([[10, { r: 255, g: 0, b: 0, a: 1 }]]) }),
            ...drawn({
                changes: LINE,
                colors: new Map([[10, { r: 0, g: 0, b: 255, a: 1 }]]),
            }),
            ...drawn({
                models: new Map([[10, "pit/marimba-5.0"]]),
                colors: new Map([[10, { r: 0, g: 255, b: 0, a: 1 }]]),
            }),
        ];
        const { content, warnings } = await pdfPage(props);
        expect(warnings).toEqual([]);
        // Each one's fill color is set on the page (PDF "r g b scn")
        for (const color of ["1 0 0 scn", "0 0 1 scn", "0 1 0 scn"])
            expect(content).toContain(color);
        expect((await pdfPage([])).content).not.toContain("1 0 0 scn");
    });
});
