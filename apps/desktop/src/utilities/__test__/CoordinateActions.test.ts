// @vitest-environment node
import MarcherPage from "@/global/classes/MarcherPage";
import {
    alignHorizontally,
    alignVertically,
    checkMarcherPagesAreSamePage,
    evenlyDistributeHorizontally,
    evenlyDistributeVertically,
    inLineOrder,
    flipHorizontal,
    flipVertical,
    getRoundCoordinates,
    getRoundCoordinates2,
} from "../CoordinateActions";
import { describe, expect, it } from "vitest";
import { mockNCAAFieldProperties } from "@/__mocks__/globalMocks";
import { UiSettings } from "@/stores/UiSettingsStore";
import { FieldProperties } from "@openmarch/core";

describe("CoordinateActions", () => {
    // Convert the field properties to use the legacy PixelsPerStep (which was 24)
    // These tests can be written later
    const fieldProperties = new FieldProperties({
        ...mockNCAAFieldProperties,
        stepSizeInches:
            mockNCAAFieldProperties.stepSizeInches *
            (24 / mockNCAAFieldProperties.stepSizeInches),
    });

    describe("checkMarcherPagesAreSamePage", () => {
        it("should return true if all marcherPages are on the same page", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 200 },
                { marcher_id: 2, page_id: 1, x: 153, y: 246 },
                { marcher_id: 3, page_id: 1, x: 195, y: 2 },
                { marcher_id: 4, page_id: 1, x: -4, y: -9584 },
                { marcher_id: 5, page_id: 1, x: 686, y: 783 },
                { marcher_id: 5, page_id: 1, x: 485.1, y: 884.9 },
            ] as MarcherPage[];
            expect(checkMarcherPagesAreSamePage(marcherPages)).toBeTruthy();
        });
        it("should return false if all marcherPages are not on the same page", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 200 },
                { marcher_id: 2, page_id: 2, x: 153, y: 246 },
                { marcher_id: 3, page_id: 1, x: 195, y: 2 },
                { marcher_id: 4, page_id: 3, x: -4, y: -9584 },
                { marcher_id: 5, page_id: 1, x: 686, y: 783 },
                { marcher_id: 5, page_id: 4, x: 485.1, y: 884.9 },
            ] as MarcherPage[];
            expect(
                checkMarcherPagesAreSamePage(marcherPages, false),
            ).toBeFalsy();
        });
    });
    describe("getRoundCoordinates", () => {
        describe("nearest whole step", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 200 },
                { marcher_id: 2, page_id: 2, x: 153, y: 246 },
                { marcher_id: 3, page_id: 3, x: 195, y: 2 },
                { marcher_id: 4, page_id: 4, x: -4, y: -9584 },
                { marcher_id: 5, page_id: 5, x: 686, y: 783 },
                { marcher_id: 5, page_id: 5, x: 485.1, y: 884.9 },
            ] as MarcherPage[];
            const denominatorX = 1;
            const denominatorY = 1;

            it("should round coordinates on both axes", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: true,
                    yAxis: true,
                });

                expect(result).toEqual([
                    {
                        marcher_id: 1,
                        page_id: 1,
                        x: 96,
                        y: 195.96,
                    },
                    {
                        marcher_id: 2,
                        page_id: 2,
                        x: 156,
                        y: 243.96,
                    },
                    {
                        marcher_id: 3,
                        page_id: 3,
                        x: 192,
                        y: 3.96,
                    },
                    {
                        marcher_id: 4,
                        page_id: 4,
                        x: 0,
                        y: -9584.04,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 684,
                        y: 783.96,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 480,
                        y: 879.96,
                    },
                ]);
            });

            it("should round coordinates on the x-axis only", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: true,
                    yAxis: false,
                });

                expect(result).toEqual([
                    { marcher_id: 1, page_id: 1, x: 96, y: 200 },
                    { marcher_id: 2, page_id: 2, x: 156, y: 246 },
                    { marcher_id: 3, page_id: 3, x: 192, y: 2 },
                    { marcher_id: 4, page_id: 4, x: 0, y: -9584 },
                    { marcher_id: 5, page_id: 5, x: 684, y: 783 },
                    { marcher_id: 5, page_id: 5, x: 480, y: 884.9 },
                ]);
            });

            it("should round coordinates on the y-axis only", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: false,
                    yAxis: true,
                });

                expect(result).toEqual([
                    {
                        marcher_id: 1,
                        page_id: 1,
                        x: 100,
                        y: 195.96,
                    },
                    {
                        marcher_id: 2,
                        page_id: 2,
                        x: 153,
                        y: 243.96,
                    },
                    {
                        marcher_id: 3,
                        page_id: 3,
                        x: 195,
                        y: 3.96,
                    },
                    {
                        marcher_id: 4,
                        page_id: 4,
                        x: -4,
                        y: -9584.04,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 686,
                        y: 783.96,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 485.1,
                        y: 879.96,
                    },
                ]);
            });

            it("should not round coordinates on any axis", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: false,
                    yAxis: false,
                });

                expect(result).toEqual(
                    marcherPages.map((mp) => ({
                        marcher_id: mp.marcher_id,
                        page_id: mp.page_id,
                        x: mp.x,
                        y: mp.y,
                    })),
                );
            });
        });

        describe("nearest quarter step", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 200 },
                { marcher_id: 2, page_id: 2, x: 152.5, y: 247.5 },
                { marcher_id: 3, page_id: 3, x: 195.43, y: 0.15 },
                { marcher_id: 4, page_id: 4, x: -4.666, y: -9582.09 },
                { marcher_id: 5, page_id: 5, x: 685.0001, y: 782.9999 },
                { marcher_id: 5, page_id: 5, x: 488.625, y: 881.125 },
            ] as MarcherPage[];
            const denominatorX = 4;
            const denominatorY = 4;
            it("should round coordinates to the nearest .25 on both axes", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: true,
                    yAxis: true,
                });

                expect(result).toEqual([
                    {
                        marcher_id: 1,
                        page_id: 1,
                        x: 99,
                        y: 198.96,
                    },
                    {
                        marcher_id: 2,
                        page_id: 2,
                        x: 153,
                        y: 246.96,
                    },
                    {
                        marcher_id: 3,
                        page_id: 3,
                        x: 195,
                        y: 0.96,
                    },
                    {
                        marcher_id: 4,
                        page_id: 4,
                        x: -6,
                        y: -9581.04,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 684,
                        y: 783.96,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 489,
                        y: 879.96,
                    },
                ]);
            });
        });

        describe("nearest half step", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 200 },
                { marcher_id: 2, page_id: 2, x: 152.5, y: 247.5 },
                { marcher_id: 3, page_id: 3, x: 195.43, y: 0.15 },
                { marcher_id: 4, page_id: 4, x: -4.666, y: -9582.09 },
                { marcher_id: 5, page_id: 5, x: 685.0001, y: 782.9999 },
                { marcher_id: 5, page_id: 5, x: 488.625, y: 881.125 },
            ] as MarcherPage[];
            const denominatorX = 2;
            const denominatorY = 2;
            it("should round coordinates to the nearest .5 on both axes", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: true,
                    yAxis: true,
                });

                expect(result).toEqual([
                    {
                        marcher_id: 1,
                        page_id: 1,
                        x: 102,
                        y: 201.96,
                    },
                    {
                        marcher_id: 2,
                        page_id: 2,
                        x: 150,
                        y: 249.96,
                    },
                    {
                        marcher_id: 3,
                        page_id: 3,
                        x: 198,
                        y: -2.04,
                    },
                    {
                        marcher_id: 4,
                        page_id: 4,
                        x: -6,
                        y: -9584.04,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 684,
                        y: 783.96,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 486,
                        y: 879.96,
                    },
                ]);
            });
        });

        describe("nearest tenth step", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 200 },
                { marcher_id: 2, page_id: 2, x: 152.5, y: 247.5 },
                { marcher_id: 3, page_id: 3, x: 195.43, y: 0.15 },
                { marcher_id: 4, page_id: 4, x: -4.666, y: -9582.09 },
                { marcher_id: 5, page_id: 5, x: 685.0001, y: 782.9999 },
                { marcher_id: 5, page_id: 5, x: 488.625, y: 881.125 },
            ] as MarcherPage[];
            const denominatorX = 10;
            const denominatorY = 10;
            it("should round coordinates to the nearest .1 on both axes", () => {
                const result = getRoundCoordinates({
                    marcherPages,
                    denominatorX,
                    denominatorY,
                    fieldProperties: fieldProperties,
                    xAxis: true,
                    yAxis: true,
                });

                expect(result).toEqual([
                    {
                        marcher_id: 1,
                        page_id: 1,
                        x: 99.6,
                        y: 199.56,
                    },
                    {
                        marcher_id: 2,
                        page_id: 2,
                        x: 152.4,
                        y: 247.56,
                    },
                    {
                        marcher_id: 3,
                        page_id: 3,
                        x: 195.6,
                        y: 0.36,
                    },
                    {
                        marcher_id: 4,
                        page_id: 4,
                        x: -4.8,
                        y: -9581.64,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 685.2,
                        y: 782.76,
                    },
                    {
                        marcher_id: 5,
                        page_id: 5,
                        x: 488.4,
                        y: 881.16,
                    },
                ]);
            });
        });
    });

    describe("alignVertically", () => {
        it("should do nothing when only no marcherPages are given", () => {
            const marcherPages = [] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            expect(result).toEqual([]);
        });

        it("should do nothing when only one marcherPage is given", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 100, x: 100 },
            ] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            expect(result).toEqual([]);
        });

        it("should do nothing when two marcherPages are given", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 100, x: 100 },
                { marcher_id: 2, page_id: 1, y: 200, x: 153 },
            ] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            expect(result).toEqual([]);
        });

        it("should align marcherPages vertically by average", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 100 },
                { marcher_id: 2, page_id: 1, x: 153, y: 150 },
                { marcher_id: 3, page_id: 1, x: 195, y: 200 },
                { marcher_id: 4, page_id: 1, x: -4, y: 250 },
                { marcher_id: 5, page_id: 1, x: 686, y: 300 },
                { marcher_id: 5, page_id: 1, x: 485.1, y: 2 },
            ] as MarcherPage[];
            const expectedNewY = 167;
            const result = alignVertically({
                marcherPages,
            });
            result.forEach((marcherPage) => {
                expect(marcherPage.y).toBe(expectedNewY);
            });
        });
        it("should not move marcherPages with same coordinate", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 525 },
                { marcher_id: 2, page_id: 1, x: 153, y: 525 },
                { marcher_id: 3, page_id: 1, x: 195, y: 525 },
                { marcher_id: 4, page_id: 1, x: -4, y: 525 },
                { marcher_id: 5, page_id: 1, x: 686, y: 525 },
                { marcher_id: 5, page_id: 1, x: 485.1, y: 525 },
            ] as MarcherPage[];
            const expectedNewY = 525;
            const result = alignVertically({
                marcherPages,
            });
            result.forEach((marcherPage) => {
                expect(marcherPage.y).toBe(expectedNewY);
            });
        });
    });

    describe("alignHorizontally", () => {
        it("should align marcherPages vertically by average", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: 100 },
                { marcher_id: 2, page_id: 1, x: 150, y: 153 },
                { marcher_id: 3, page_id: 1, x: 200, y: 195 },
                { marcher_id: 4, page_id: 1, x: 250, y: -4 },
                { marcher_id: 5, page_id: 1, x: 300, y: 686 },
                { marcher_id: 5, page_id: 1, x: 2, y: 485 },
            ] as MarcherPage[];
            const expectedNewX = 167;
            const result = alignHorizontally({
                marcherPages,
            });
            result.forEach((marcherPage) => {
                expect(marcherPage.x).toBe(expectedNewX);
            });
        });
        it("should not move marcherPages with same coordinate", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 525, y: 100 },
                { marcher_id: 2, page_id: 1, x: 525, y: 153 },
                { marcher_id: 3, page_id: 1, x: 525, y: 195 },
                { marcher_id: 4, page_id: 1, x: 525, y: -4 },
                { marcher_id: 5, page_id: 1, x: 525, y: 686 },
                { marcher_id: 5, page_id: 1, x: 525, y: 485.1 },
            ] as MarcherPage[];
            const expectedNewX = 525;
            const result = alignHorizontally({
                marcherPages,
            });
            result.forEach((marcherPage) => {
                expect(marcherPage.x).toBe(expectedNewX);
            });
        });
    });

    describe("inLineOrder", () => {
        const order = (points: [number, number][], axis: "x" | "y") =>
            inLineOrder(
                points.map(([x, y], id) => ({ id, x, y })),
                axis,
                1,
            ).map(({ id }) => id);

        it("orders points by where they stand along the axis", () => {
            const points: [number, number][] = [
                [30, 0],
                [10, 5],
                [20, 9],
            ];
            expect(order(points, "x")).toEqual([1, 2, 0]);
            expect(order(points, "y")).toEqual([0, 1, 2]);
        });

        it("keeps a column in order whichever way tiny differences in x lean", () => {
            const column = (x: number[]) =>
                x.map((dx, i): [number, number] => [100 + dx, 50 - i * 10]);
            expect(order(column([0, 0, 0, 0]), "x")).toEqual([0, 1, 2, 3]);
            expect(order(column([0.3, 0, 0.2, 0.1]), "x")).toEqual([
                0, 1, 2, 3,
            ]);
            expect(order(column([0.1, 0.2, 0, 0.3]), "x")).toEqual([
                0, 1, 2, 3,
            ]);
        });

        it("keeps a steep diagonal in order when each neighbor is nearly level with the next", () => {
            const points = [4, 1, 3, 0, 2].map((i): [number, number] => [
                i * 0.6,
                i * 10,
            ]);
            expect(order(points, "x")).toEqual([3, 1, 4, 2, 0]);
        });

        it("orders a block file by file, from the front, whatever order it came in", () => {
            // Two files of three: x 0 then 20, the front (largest y) first in each
            const block: [number, number][] = [
                [0, 40],
                [0, 20],
                [0, 0],
                [20, 40],
                [20, 20],
                [20, 0],
            ];
            for (const selected of [
                [0, 1, 2, 3, 4, 5],
                [5, 4, 3, 2, 1, 0],
                [2, 0, 3, 1, 5, 4],
                [1, 5, 0, 4, 2, 3],
            ]) {
                const spots = order(
                    selected.map((spot) => block[spot]!),
                    "x",
                );
                expect(spots.map((id) => selected[id])).toEqual([
                    0, 1, 2, 3, 4, 5,
                ]);
            }
        });

        it("doesn't reorder the list it was given", () => {
            const points = [
                { x: 2, y: 0 },
                { x: 1, y: 0 },
            ];
            inLineOrder(points, "x", 0.1);
            expect(points.map((p) => p.x)).toEqual([2, 1]);
        });
    });

    describe("evenly distribute horizontally", () => {
        it("should distribute marcherPages evenly horizontally", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 100, y: -50 },
                { marcher_id: 2, page_id: 1, x: 123, y: 153 },
                { marcher_id: 3, page_id: 1, x: 125, y: 700 },
                { marcher_id: 4, page_id: 1, x: 145, y: -4 },
                { marcher_id: 5, page_id: 1, x: 250, y: 686 },
                { marcher_id: 6, page_id: 1, x: 0, y: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, x: 50, y: -50 },
                { marcher_id: 2, page_id: 1, x: 100, y: 153 },
                { marcher_id: 3, page_id: 1, x: 150, y: 700 },
                { marcher_id: 4, page_id: 1, x: 200, y: -4 },
                { marcher_id: 5, page_id: 1, x: 250, y: 686 },
                { marcher_id: 6, page_id: 1, x: 0, y: 485 },
            ] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marcherPages evenly horizontally even when X is equal", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 0, y: 100 },
                { marcher_id: 2, page_id: 1, x: 0, y: 153 },
                { marcher_id: 3, page_id: 1, x: 0, y: 195 },
                { marcher_id: 4, page_id: 1, x: 0, y: -4 },
                { marcher_id: 5, page_id: 1, x: 0, y: 686 },
                { marcher_id: 6, page_id: 1, x: 0, y: 485 },
                { marcher_id: 7, page_id: 1, x: 300, y: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, x: 50, y: 100 },
                { marcher_id: 2, page_id: 1, x: 100, y: 153 },
                { marcher_id: 3, page_id: 1, x: 150, y: 195 },
                { marcher_id: 4, page_id: 1, x: 0, y: -4 },
                { marcher_id: 5, page_id: 1, x: 250, y: 686 },
                { marcher_id: 6, page_id: 1, x: 200, y: 485 },
                { marcher_id: 7, page_id: 1, x: 300, y: 485 },
            ] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marcherPages evenly horizontally with floating point numbers", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 4.6543, y: 100 },
                { marcher_id: 2, page_id: 1, x: 11.2, y: 153 },
                { marcher_id: 3, page_id: 1, x: 12.5, y: 195 },
                { marcher_id: 4, page_id: 1, x: 5.9, y: -4 },
                { marcher_id: 5, page_id: 1, x: 3, y: 686 },
                { marcher_id: 6, page_id: 1, x: 0, y: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, x: 5, y: 100 },
                { marcher_id: 2, page_id: 1, x: 10, y: 153 },
                { marcher_id: 3, page_id: 1, x: 12.5, y: 195 },
                { marcher_id: 4, page_id: 1, x: 7.5, y: -4 },
                { marcher_id: 5, page_id: 1, x: 2.5, y: 686 },
                { marcher_id: 6, page_id: 1, x: 0, y: 485 },
            ];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marcherPages evenly horizontally with negative numbers", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 50, y: 100 },
                { marcher_id: 2, page_id: 1, x: -3, y: 153 },
                { marcher_id: 3, page_id: 1, x: -1, y: 195 },
                { marcher_id: 4, page_id: 1, x: -75.65, y: -4 },
                { marcher_id: 5, page_id: 1, x: -22.43, y: 686 },
                { marcher_id: 6, page_id: 1, x: -200, y: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, x: 50, y: 100 },
                { marcher_id: 2, page_id: 1, x: -50, y: 153 },
                { marcher_id: 3, page_id: 1, x: 0, y: 195 },
                { marcher_id: 4, page_id: 1, x: -150, y: -4 },
                { marcher_id: 5, page_id: 1, x: -100, y: 686 },
                { marcher_id: 6, page_id: 1, x: -200, y: 485 },
            ] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marchers horizontally intelligently when Y is the same", () => {
            // When the X coordinate is the same, the marcher should be closest to the next marcher with the nearest Y
            // This is for things like create diagonals or lines of marchers
            const marcherPages = [
                { marcher_id: 1, page_id: 1, x: 5, y: 150 },
                { marcher_id: 2, page_id: 1, x: 5, y: 200 },
                { marcher_id: 3, page_id: 1, x: 50, y: 350 },
                { marcher_id: 4, page_id: 1, x: 5, y: 300 },
                { marcher_id: 5, page_id: 1, x: 5, y: 250 },
                { marcher_id: 6, page_id: 1, x: -200, y: 100 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, x: -150, y: 150 },
                { marcher_id: 2, page_id: 1, x: -100, y: 200 },
                { marcher_id: 3, page_id: 1, x: 50, y: 350 },
                { marcher_id: 4, page_id: 1, x: 0, y: 300 },
                { marcher_id: 5, page_id: 1, x: -50, y: 250 },
                { marcher_id: 6, page_id: 1, x: -200, y: 100 },
            ] as MarcherPage[];
            const result = evenlyDistributeHorizontally({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });
    });

    describe("evenly distribute vertically", () => {
        it("should do nothing when only no marcherPages are given", () => {
            const marcherPages = [] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            expect(result).toEqual([]);
        });

        it("should do nothing when only one marcherPage is given", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 100, x: 100 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            expect(result).toEqual([]);
        });

        it("should do nothing when two marcherPages are given", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 100, x: 100 },
                { marcher_id: 2, page_id: 1, y: 200, x: 153 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            expect(result).toEqual([]);
        });

        it("should distribute marcherPages evenly vertically", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 100, x: -50 },
                { marcher_id: 2, page_id: 1, y: 123, x: 153 },
                { marcher_id: 3, page_id: 1, y: 125, x: 700 },
                { marcher_id: 4, page_id: 1, y: 145, x: -4 },
                { marcher_id: 5, page_id: 1, y: 250, x: 686 },
                { marcher_id: 6, page_id: 1, y: 0, x: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, y: 50, x: -50 },
                { marcher_id: 2, page_id: 1, y: 100, x: 153 },
                { marcher_id: 3, page_id: 1, y: 150, x: 700 },
                { marcher_id: 4, page_id: 1, y: 200, x: -4 },
                { marcher_id: 5, page_id: 1, y: 250, x: 686 },
                { marcher_id: 6, page_id: 1, y: 0, x: 485 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marcherPages evenly vertically even when Y is equal", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 0, x: 100 },
                { marcher_id: 2, page_id: 1, y: 0, x: 153 },
                { marcher_id: 3, page_id: 1, y: 0, x: 195 },
                { marcher_id: 4, page_id: 1, y: 0, x: -4 },
                { marcher_id: 5, page_id: 1, y: 0, x: 686 },
                { marcher_id: 6, page_id: 1, y: 0, x: 485 },
                { marcher_id: 7, page_id: 1, y: 300, x: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, y: 50, x: 100 },
                { marcher_id: 2, page_id: 1, y: 100, x: 153 },
                { marcher_id: 3, page_id: 1, y: 150, x: 195 },
                { marcher_id: 4, page_id: 1, y: 0, x: -4 },
                { marcher_id: 5, page_id: 1, y: 250, x: 686 },
                { marcher_id: 6, page_id: 1, y: 200, x: 485 },
                { marcher_id: 7, page_id: 1, y: 300, x: 485 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marcherPages evenly vertically with floating point numbers", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 4.6543, x: 100 },
                { marcher_id: 2, page_id: 1, y: 11.2, x: 153 },
                { marcher_id: 3, page_id: 1, y: 12.5, x: 195 },
                { marcher_id: 4, page_id: 1, y: 5.9, x: -4 },
                { marcher_id: 5, page_id: 1, y: 3, x: 686 },
                { marcher_id: 6, page_id: 1, y: 0, x: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, y: 5, x: 100 },
                { marcher_id: 2, page_id: 1, y: 10, x: 153 },
                { marcher_id: 3, page_id: 1, y: 12.5, x: 195 },
                { marcher_id: 4, page_id: 1, y: 7.5, x: -4 },
                { marcher_id: 5, page_id: 1, y: 2.5, x: 686 },
                { marcher_id: 6, page_id: 1, y: 0, x: 485 },
            ];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marcherPages evenly vertically with negative numbers", () => {
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 50, x: 100 },
                { marcher_id: 2, page_id: 1, y: -3, x: 153 },
                { marcher_id: 3, page_id: 1, y: -1, x: 195 },
                { marcher_id: 4, page_id: 1, y: -75.65, x: -4 },
                { marcher_id: 5, page_id: 1, y: -22.43, x: 686 },
                { marcher_id: 6, page_id: 1, y: -200, x: 485 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, y: 50, x: 100 },
                { marcher_id: 2, page_id: 1, y: -50, x: 153 },
                { marcher_id: 3, page_id: 1, y: 0, x: 195 },
                { marcher_id: 4, page_id: 1, y: -150, x: -4 },
                { marcher_id: 5, page_id: 1, y: -100, x: 686 },
                { marcher_id: 6, page_id: 1, y: -200, x: 485 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marchers vertically intelligently when Y is the same", () => {
            // When the X coordinate is the same, the marcher should be closest to the next marcher with the nearest Y
            // This is for things like create diagonals or lines of marchers
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 5, x: 150 },
                { marcher_id: 2, page_id: 1, y: 5, x: 200 },
                { marcher_id: 3, page_id: 1, y: 50, x: 350 },
                { marcher_id: 4, page_id: 1, y: 5, x: 300 },
                { marcher_id: 5, page_id: 1, y: 5, x: 250 },
                { marcher_id: 6, page_id: 1, y: -200, x: 100 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, y: -150, x: 150 },
                { marcher_id: 2, page_id: 1, y: -100, x: 200 },
                { marcher_id: 3, page_id: 1, y: 50, x: 350 },
                { marcher_id: 4, page_id: 1, y: 0, x: 300 },
                { marcher_id: 5, page_id: 1, y: -50, x: 250 },
                { marcher_id: 6, page_id: 1, y: -200, x: 100 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });

        it("should distribute marchers vertically intelligently when Y is the same in the reverse direction", () => {
            // When the X coordinate is the same, the marcher should be closest to the next marcher with the nearest Y
            // This is for things like create diagonals or lines of marchers
            const marcherPages = [
                { marcher_id: 1, page_id: 1, y: 5, x: 150 },
                { marcher_id: 2, page_id: 1, y: 5, x: 200 },
                { marcher_id: 3, page_id: 1, y: -50, x: 350 },
                { marcher_id: 4, page_id: 1, y: 5, x: 300 },
                { marcher_id: 5, page_id: 1, y: 5, x: 250 },
                { marcher_id: 6, page_id: 1, y: 200, x: 100 },
            ] as MarcherPage[];
            const expectedMarcherPages = [
                { marcher_id: 1, page_id: 1, y: 150, x: 150 },
                { marcher_id: 2, page_id: 1, y: 100, x: 200 },
                { marcher_id: 3, page_id: 1, y: -50, x: 350 },
                { marcher_id: 4, page_id: 1, y: 0, x: 300 },
                { marcher_id: 5, page_id: 1, y: 50, x: 250 },
                { marcher_id: 6, page_id: 1, y: 200, x: 100 },
            ] as MarcherPage[];
            const result = evenlyDistributeVertically({
                fieldProperties,
                marcherPages,
            });
            // Compare the sets to ignore order
            expect(new Set(result)).toEqual(new Set(expectedMarcherPages));
        });
    });
    it.each([
        {
            coordinate: { xPixels: 100, yPixels: 100 },
            expected: { xPixels: 100, yPixels: 100 },
        },
        {
            coordinate: { xPixels: 109, yPixels: 109 },
            expected: { xPixels: 100, yPixels: 100 },
        },
        {
            coordinate: { xPixels: 91, yPixels: 91 },
            expected: { xPixels: 100, yPixels: 100 },
        },
        {
            coordinate: { xPixels: 90, yPixels: 90 },
            expected: { xPixels: 100, yPixels: 100 },
        },
        {
            coordinate: { xPixels: 89, yPixels: 89 },
            expected: { xPixels: 80, yPixels: 80 },
        },
        {
            coordinate: { xPixels: 110, yPixels: 110 },
            expected: { xPixels: 120, yPixels: 120 },
        },
    ])("getRoundCoordinates2 - 100x100, 20 pps", ({ coordinate, expected }) => {
        const fieldProperties = {
            centerFrontPoint: { xPixels: 100, yPixels: 100 },
            pixelsPerStep: 20,
        };
        const uiSettings: Pick<UiSettings, "coordinateRounding"> = {
            coordinateRounding: {
                nearestXSteps: 1,
                referencePointX: 0,
                nearestYSteps: 1,
                referencePointY: 0,
            },
        };
        const roundedCoordinates = getRoundCoordinates2({
            coordinate,
            fieldProperties,
            uiSettings,
        });

        expect(roundedCoordinates).toEqual(expected);
    });
});

describe("flipping around a point", () => {
    const pages = [
        { marcher_id: 1, page_id: 7, x: 100, y: 40, notes: null },
        { marcher_id: 2, page_id: 7, x: 140, y: 80, notes: null },
    ] as unknown as Parameters<typeof flipHorizontal>[0];

    it("flips about the marchers' own center by default", () => {
        const out = flipHorizontal(pages);
        expect(out.map((p) => p.x)).toEqual([140, 100]);
        expect(out.map((p) => p.y)).toEqual([40, 80]);
    });

    it("flips side to side about a line through the point given", () => {
        const out = flipHorizontal(pages, { x: 200, y: 0 });
        expect(out.map((p) => p.x)).toEqual([300, 260]);
        expect(out.map((p) => p.y)).toEqual([40, 80]);
    });

    it("flips front to back about a line through the point given", () => {
        const out = flipVertical(pages, { x: 0, y: 100 });
        expect(out.map((p) => p.x)).toEqual([100, 140]);
        expect(out.map((p) => p.y)).toEqual([160, 120]);
    });
});
