import { describeDbTests } from "@/test/base";
import { renderHook, waitFor } from "@testing-library/react";
import type { UseQueryResult } from "@tanstack/react-query";
import { _combineTimingObjects, useTimingObjects } from "../useTimingObjects";
import { describe, expect, it } from "vitest";
import {
    FIRST_BEAT_ID,
    FIRST_PAGE_ID,
    type DatabaseBeat,
    type DatabaseMeasure,
    type DatabasePage,
} from "@/db-functions";
import type { DatabaseUtility } from "@/db-functions/utility";

describeDbTests("useTimingObjects", (it) => {
    it("returns the correct data by default", async ({ wrapper, db }) => {
        const { result } = renderHook(() => useTimingObjects(), { wrapper });
        await waitFor(() => {
            expect(result.current.pages).toHaveLength(1);
            expect(result.current.beats).toHaveLength(1);
        });

        expect(result.current.measures).toHaveLength(0);
        expect(result.current.fetchTimingObjects).toBeDefined();
        expect(result.current.isLoading).toBe(false);
        expect(result.current.hasError).toBe(false);

        expect(result.current.pages[0].id).toBe(FIRST_PAGE_ID);
        expect(result.current.pages[0].beats[0].id).toBe(FIRST_BEAT_ID);
        expect(result.current.pages[0].duration).toBe(0);
        expect(result.current.pages[0].timestamp).toBe(0);
    });
    it("returns the correct data given more pages", async ({
        wrapper,
        db,
        marchersAndPages,
    }) => {
        const { result } = renderHook(() => useTimingObjects(), { wrapper });
        await waitFor(() => {
            expect(result.current.pages).toHaveLength(
                marchersAndPages.expectedPages.length,
            );
            expect(result.current.beats).toHaveLength(
                marchersAndPages.expectedBeats.length,
            );
        });
    });
});

describe("_combineTimingObjects", () => {
    const beat = (id: number, position: number): DatabaseBeat => ({
        id,
        position,
        duration: 0.5,
        include_in_measure: true,
        notes: null,
        created_at: "",
        updated_at: "",
    });
    const result = <T,>(data: T) =>
        ({ data, isLoading: false, isError: false }) as UseQueryResult<T>;
    const results = (
        beats: DatabaseBeat[],
        pages: DatabasePage[],
        measures: DatabaseMeasure[],
        utility: DatabaseUtility,
    ) =>
        [
            result(pages),
            result(measures),
            result(beats),
            result(utility),
            result(undefined),
        ] as Parameters<typeof _combineTimingObjects>[0];

    it("doesn't reorder the cached query arrays, and shares one build for the same data", () => {
        // Out of order on purpose, as the cache may hold them
        const beats = [beat(3, 2), beat(1, 0), beat(2, 1)];
        const pages: DatabasePage[] = [
            { id: 2, start_beat: 2, is_subset: false, notes: null },
            { id: 1, start_beat: 1, is_subset: false, notes: null },
        ];
        const measures: DatabaseMeasure[] = [];
        const utility = { id: 0, last_page_counts: 1 } as DatabaseUtility;

        const first = _combineTimingObjects(
            results(beats, pages, measures, utility),
        );
        expect(beats.map((b) => b.id)).toEqual([3, 1, 2]);
        expect(pages.map((p) => p.id)).toEqual([2, 1]);
        expect(first.beats.map((b) => b.id)).toEqual([1, 2, 3]);
        expect(first.pages.map((p) => p.id)).toEqual([1, 2]);

        // Another observer with the same cached data gets the same objects
        expect(
            _combineTimingObjects(results(beats, pages, measures, utility)),
        ).toBe(first);
        // New data is built again
        const rebuilt = _combineTimingObjects(
            results([...beats], pages, measures, utility),
        );
        expect(rebuilt).not.toBe(first);
        expect(rebuilt.pages.map((p) => p.id)).toEqual([1, 2]);
    });

    describe("sharing with the last build", () => {
        const measure = (id: number, start_beat: number): DatabaseMeasure =>
            ({ id, start_beat, rehearsal_mark: null }) as DatabaseMeasure;
        const beats = Array.from({ length: 8 }, (_, i) => beat(i + 1, i));
        const measures = [measure(1, 1), measure(2, 5)];
        const pages: DatabasePage[] = [
            { id: 0, start_beat: 1, is_subset: false, notes: null },
            { id: 1, start_beat: 2, is_subset: false, notes: null },
            { id: 2, start_beat: 4, is_subset: false, notes: null },
            { id: 3, start_beat: 7, is_subset: false, notes: null },
        ];
        const utility = { id: 0, last_page_counts: 2 } as DatabaseUtility;
        /** The same data built with nothing to share with: other objects in between. */
        const unshared = (...args: Parameters<typeof results>) => {
            _combineTimingObjects(results([], [], [], { ...utility }));
            return _combineTimingObjects(
                results(...(structuredClone(args) as typeof args)),
            );
        };
        const data = ({
            countGrid: _,
            ...rest
        }: ReturnType<typeof _combineTimingObjects>) => rest;

        it("keeps the beats, the measures and the pages a page flag didn't move", () => {
            const first = _combineTimingObjects(
                results(beats, pages, measures, utility),
            );
            const moved = pages.map((p) =>
                p.id === 3 ? { ...p, start_beat: 6 } : p,
            );
            const next = _combineTimingObjects(
                results(beats, moved, measures, utility),
            );
            expect(next.beats).toBe(first.beats);
            expect(next.measures).toBe(first.measures);
            expect(next.countGrid).toBe(first.countGrid);
            expect(next.pages).not.toBe(first.pages);
            expect(next.pages[1]).toBe(first.pages[1]);
            expect(next.pages[2]).not.toBe(first.pages[2]);
            expect(next.pages[2]!.beats.map((b) => b.id)).toEqual([4, 5]);
            expect(next.pages[3]!.beats.map((b) => b.id)).toEqual([6, 7]);
            const fresh = unshared(beats, moved, measures, utility);
            expect(data(next)).toEqual(data(fresh));
        });

        it("builds a changed beat again everywhere it appears", () => {
            const first = _combineTimingObjects(
                results(beats, pages, measures, utility),
            );
            const slower = beats.map((b) =>
                b.id === 5 ? { ...b, duration: 1 } : b,
            );
            const next = _combineTimingObjects(
                results(slower, pages, measures, utility),
            );
            expect(next.beats[3]).toBe(first.beats[3]);
            expect(next.beats[4]!.duration).toBe(1);
            // Every later beat starts later
            expect(next.beats[5]!.timestamp).toBe(3);
            expect(next.measures[1]!.duration).toBe(2.5);
            expect(next.pages[2]!.duration).toBe(2);
            expect(next.countGrid).not.toBe(first.countGrid);
            const fresh = unshared(slower, pages, measures, utility);
            expect(data(next)).toEqual(data(fresh));
        });

        it("follows a measure moved over the same beats", () => {
            const first = _combineTimingObjects(
                results(beats, pages, measures, utility),
            );
            const moved = [measures[0]!, measure(2, 4)];
            const next = _combineTimingObjects(
                results(beats, pages, moved, utility),
            );
            expect(next.beats).toBe(first.beats);
            expect(next.measures[1]!.startBeat.id).toBe(4);
            expect(next.countGrid).not.toBe(first.countGrid);
            const fresh = unshared(beats, pages, moved, utility);
            expect(data(next)).toEqual(data(fresh));
        });
    });
});
