import { describe, expect, it } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import type Beat from "@/global/classes/Beat";
import type Marcher from "@/global/classes/Marcher";
import { fromDatabaseMeasures } from "@/global/classes/Measure";
import { fromDatabasePages, measureRangeString } from "@/global/classes/Page";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import tolgee from "@/global/singletons/Tolgee";
import { buildCoordinateSheets } from "../coordinateSheets";
import { pagePositionMapFromRows } from "../exportPagePositions";

const fieldProperties =
    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;

/** The Measures column of a one-page show in 4/4, on a full and a quarter sheet. */
function measuresPrinted(startBeat: number, counts: number) {
    ReadableCoords.setFieldProperties(fieldProperties);
    // Beat 0, then eight measures of four counts
    const allBeats: Beat[] = Array.from({ length: 33 }, (_, i) => ({
        id: i,
        position: i,
        duration: 0.5,
        includeInMeasure: true,
        notes: null,
        index: i,
        timestamp: i * 0.5,
    }));
    const stamps = { created_at: "", updated_at: "" };
    const allMeasures = fromDatabaseMeasures({
        databaseMeasures: Array.from({ length: 8 }, (_, i) => ({
            ...stamps,
            id: i + 1,
            start_beat: 1 + i * 4,
            rehearsal_mark: null,
            notes: null,
        })) as Parameters<typeof fromDatabaseMeasures>[0]["databaseMeasures"],
        allBeats,
    });
    const page = { ...stamps, is_subset: false, notes: null };
    const pages = fromDatabasePages({
        databasePages: [
            { ...page, id: 0, start_beat: 0 },
            { ...page, id: 1, start_beat: startBeat },
        ] as Parameters<typeof fromDatabasePages>[0]["databasePages"],
        allMeasures,
        allBeats,
        lastPageCounts: counts,
    });
    const marcher = {
        id: 1,
        name: "Ana",
        section: "Trumpet",
        drill_number: "T1",
    } as Marcher & { name: string };
    const cell = (quarterPages: boolean) => {
        const [sheet] = buildCoordinateSheets({
            marchers: [marcher],
            pages,
            positions: pagePositionMapFromRows([
                { marcher_id: 1, page_id: 1, x: 500, y: 300 },
            ]),
            fieldProperties,
            options: {
                quarterPages,
                terse: true,
                includeMeasures: true,
                useXY: false,
                roundingDenominator: 4,
            },
            t: tolgee.t,
        });
        const div = document.createElement("div");
        div.innerHTML = sheet!.renderedPage;
        return div.querySelectorAll("tbody td")[2]!.textContent;
    };
    return {
        app: measureRangeString(pages[1]!),
        full: cell(false),
        quarter: cell(true),
    };
}

describe("a quarter sheet's measures", () => {
    it.each([
        // Control: starts and ends mid-measure
        { start: 3, counts: 8, full: "1(3) - 3(2)", quarter: "1-3" },
        { start: 1, counts: 18, full: "1 - 5(2)", quarter: "1-5" },
        { start: 3, counts: 10, full: "1(3) - 3", quarter: "1-3" },
        // One measure, or part of one
        { start: 1, counts: 4, full: "1", quarter: "1" },
        { start: 2, counts: 2, full: "1(2) - 1(3)", quarter: "1" },
    ])(
        "covers every measure of a page the app shows as $full",
        ({ start, counts, full, quarter }) => {
            const printed = measuresPrinted(start, counts);
            expect(printed.app).toBe(full);
            expect(printed.full).toBe(full);
            expect(printed.quarter?.replace(/\s/g, "")).toBe(quarter);
        },
    );
});
