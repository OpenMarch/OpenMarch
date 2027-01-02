import {
    act,
    cleanup,
    createEvent,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type Beat from "@/global/classes/Beat";
import type Page from "@/global/classes/Page";
import { countsAfterLastPage } from "@/hooks/queries/usePageFlags";
import { registerActionHandler } from "@/shortcuts/registry";
import { Timeline } from "../Timeline";

/**
 * The **+** after the last page (UI-9, #1315). Where it sits as the timeline scrolls is checked in
 * the browser (e2e/browser/tests/add-page-after-last.spec.mts): jsdom lays nothing out.
 */

let unregister = () => {};
afterEach(() => {
    cleanup();
    act(() => unregister());
    unregister = () => {};
});

const BEATS: Beat[] = Array.from({ length: 17 }, (_, index) => ({
    id: index + 1,
    position: index,
    duration: index === 0 ? 0 : 0.5,
    includeInMeasure: true,
    notes: null,
    index,
    timestamp: index === 0 ? 0 : (index - 1) * 0.5,
}));
const page = (id: number, beats: Beat[]) =>
    ({
        id,
        name: String(id),
        counts: id === 0 ? 0 : beats.length,
        order: id,
        isSubset: false,
        duration: beats.length * 0.5,
        beats,
        timestamp: beats[0]!.timestamp,
    }) as unknown as Page;
const PAGES = [page(0, [BEATS[0]!]), page(1, BEATS.slice(1, 9))];
const TITLE = "Add a page of 8 counts after the last page";

const show = (props: { readOnly?: boolean; given?: boolean } = {}) =>
    render(
        <Timeline
            mode="expanded"
            beats={BEATS}
            pages={PAGES}
            measures={[]}
            timelines={[]}
            showTransport={false}
            pixelsPerBeat={16}
            playback={{ positionBeat: 1, isPlaying: false }}
            selection={null}
            onSelectionChange={vi.fn()}
            readOnly={props.readOnly}
            addPageAfterLast={
                props.given === false
                    ? undefined
                    : { title: TITLE, hint: "8 counts" }
            }
        />,
    );
const button = () => screen.queryByRole("button", { name: TITLE });

describe("+ after the last page", () => {
    it("shows with the playhead anywhere, and runs its action", () => {
        const run = vi.fn();
        unregister = registerActionHandler("timelineAddPageAfterLast", {
            run,
            isEnabled: () => true,
        });
        show();
        const click = (detail: number, at: number) => {
            const event = createEvent.click(button()!, { detail });
            Object.defineProperty(event, "timeStamp", { value: at });
            fireEvent(button()!, event);
        };
        click(1, 1000);
        expect(run).toHaveBeenCalledTimes(1);
        // A double-click's second click, which a touch screen may count as a first
        click(2, 1060);
        click(1, 1290);
        expect(run).toHaveBeenCalledTimes(1);
        // On its own, whatever the OS counts it as
        click(2, 1400);
        click(3, 1800);
        expect(run).toHaveBeenCalledTimes(3);
        // Keys aren't double-clicked
        click(0, 1850);
        expect(run).toHaveBeenCalledTimes(4);
    });

    it("isn't on a read-only timeline, or without the command", () => {
        show({ readOnly: true });
        expect(button()).toBeNull();
        cleanup();
        show({ given: false });
        expect(button()).toBeNull();
    });
});

describe("countsAfterLastPage", () => {
    const home = { id: 0, start: 0, end: 1 };
    it("is the last page's counts, else the file's default", () => {
        const last = { id: 4, start: 9, end: 21 };
        expect(
            countsAfterLastPage(
                {
                    beatCount: 40,
                    pages: [home, { id: 7, start: 1, end: 9 }, last],
                },
                16,
            ),
        ).toBe(12);
        expect(countsAfterLastPage({ beatCount: 40, pages: [home] }, 24)).toBe(
            24,
        );
    });
});
