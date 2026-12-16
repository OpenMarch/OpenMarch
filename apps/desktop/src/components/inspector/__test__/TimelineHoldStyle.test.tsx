import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import type { HoldStyle } from "@/timeline/holdStyle";
import type { Resolver, SpanInfo } from "@openmarch/core/timeline";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useHeldMarksStore } from "@/timeline/useHeldMarks";
import TimelineHoldStyle from "../TimelineHoldStyle";

/**
 * The inspector's Hold style choice (ADR 0015 D-5; fork #775): shown while a selected marcher is
 * Held at the playhead, reading the style its hold carries.
 */

/** Marcher `marcherId` Held over counts 9 to 17 */
const held = (marcherId: number, style: HoldStyle | null = null) => ({
    id: marcherId,
    marcherId,
    start: 9,
    end: 17,
    style,
});

const span = (
    marcherId: number,
    start: number,
    end: number,
    kind: SpanInfo["kind"],
): SpanInfo => ({
    marcherId,
    start,
    end,
    kind,
    assignmentId: kind === "hold" ? null : marcherId,
    transitionId: null,
    slot: null,
    assignmentEnd: kind === "hold" ? null : end,
});

/** Marchers 1 and 2 walk to count 9 and stand; marcher 3 walks on from 9 to 17 */
const SPANS: Record<number, SpanInfo[]> = {
    1: [span(1, 1, 9, "founding"), span(1, 9, Infinity, "hold")],
    2: [span(2, 1, 9, "founding"), span(2, 9, Infinity, "hold")],
    3: [
        span(3, 1, 9, "founding"),
        span(3, 9, 17, "founding"),
        span(3, 17, Infinity, "hold"),
    ],
};
const resolver = {
    marcherIds: () => [1, 2, 3],
    spanInfos: (id: number) => SPANS[id] ?? [],
} as unknown as Resolver;

const show = (ids: number[]) =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <TimelineHoldStyle marcherIds={ids} />
        </TolgeeProvider>,
    );

const choice = () => screen.queryByTestId("timeline-hold-style");

describe("TimelineHoldStyle", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    beforeEach(() => {
        useTimelineSelectionStore.setState({
            selection: { kind: "range", start: 9, end: 13 },
        });
        useHeldMarksStore.setState({ marks: [] });
        useTimelineResolverStore.setState({ resolver, version: 1 });
    });
    afterEach(cleanup);

    it("shows nothing while no selected marcher is Held at the playhead", () => {
        show([1]);
        expect(choice()).toBeNull();
        cleanup();
        // Held, but marcher 2 is the one selected
        useHeldMarksStore.setState({ marks: [held(1)] });
        show([2]);
        expect(choice()).toBeNull();
    });

    it("reads the show setting for a hold with no style, and the hold's own style", () => {
        useHeldMarksStore.setState({ marks: [held(1)] });
        show([1, 2]);
        expect(choice()).toHaveTextContent("Hold style");
        expect(screen.getByRole("combobox")).toHaveTextContent("Show setting");
        expect(screen.getByRole("combobox")).toHaveAccessibleName("Hold style");
        cleanup();

        useHeldMarksStore.setState({ marks: [held(1, "markTime")] });
        show([1]);
        expect(screen.getByRole("combobox")).toHaveTextContent("Mark time");
    });

    it("shows nothing for a marcher with a saved hold over a count it is moving on: it isn't Held there (#1507)", () => {
        // Marks read before an undo reached them still hold marcher 3 over its move
        useHeldMarksStore.setState({ marks: [held(3, "markTime")] });
        show([3]);
        expect(choice()).toBeNull();
        cleanup();
        // Beside a Held marcher, only the Held one's style is read
        useHeldMarksStore.setState({
            marks: [held(1, "stand"), held(3, "markTime")],
        });
        show([1, 3]);
        expect(screen.getByRole("combobox")).toHaveTextContent("Stand");
    });

    it("reads Mixed where the selected holds differ", () => {
        useHeldMarksStore.setState({
            marks: [held(1, "stand"), held(2, "highMarkTime")],
        });
        show([1, 2]);
        expect(screen.getByRole("combobox")).toHaveTextContent("Mixed");
    });
});
