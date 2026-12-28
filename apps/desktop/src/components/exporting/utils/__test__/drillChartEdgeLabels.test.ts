// @vitest-environment node
import { expect, it } from "vitest";
import PDFDocument from "pdfkit";
import type { FieldProperties } from "@openmarch/core";
import FootballTemplates from "@/global/classes/fieldTemplates/Football";
import GridFieldTemplates from "@/global/classes/fieldTemplates/GridFields";
import { drillChartEdges } from "../drillChartEdges";
import { drillChartSvg, fieldSvg } from "../drillChartSvg";

/** Field labels that run past the chart's edge, with the pixels cut off, as the PDF draws them */
function cutLabels(fieldProperties: FieldProperties): string[] {
    const svg = drillChartSvg({
        fieldProperties,
        field: fieldSvg(fieldProperties, { gridLines: true, halfLines: true }),
        dots: [],
        edges: drillChartEdges({ fieldProperties }),
    });
    const [left, , width] = svg
        .match(/viewBox="([^"]+)"/)![1]!
        .split(" ")
        .map(Number);
    const right = left! + width!;
    const ruler = new PDFDocument().font("Helvetica");
    return [...svg.matchAll(/<text ([^>]*)>([^<]*)<\/text>/g)].flatMap(
        ([, attributes, text]) => {
            const value = (name: string) =>
                attributes!.match(new RegExp(`${name}="([^"]*)"`))![1]!;
            const x = Number(value("x"));
            const wide = ruler
                .fontSize(Number(value("font-size")))
                .widthOfString(text!);
            const anchor = value("text-anchor");
            const from =
                anchor === "end"
                    ? x - wide
                    : anchor === "middle"
                      ? x - wide / 2
                      : x;
            const cut = Math.max(left! - from, from + wide - right);
            return cut > 1 ? [`${text} (${Math.round(cut)} px)`] : [];
        },
    );
}

it.each(
    [
        ...Object.values(FootballTemplates),
        ...Object.values(GridFieldTemplates),
    ].map((template) => [template.name, template] as const),
)("%s: every label beside the field fits on the drill chart", (_, field) => {
    expect(cutLabels(field)).toEqual([]);
});
