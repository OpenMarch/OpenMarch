import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import {
    AGENT_HIGHLIGHT_TIMEOUT_MS,
    clearAgentHighlight,
    setAgentHighlight,
    useAgentHighlightStore,
} from "@/agents/agentHighlightStore";
import {
    getSelectedMarchers,
    setSelectedMarchers,
} from "@/stores/SelectedMarchersStore";
import {
    AGENT_HIGHLIGHT_INK,
    AgentHighlightBadge,
    AgentHighlightRings,
} from "../AgentHighlightOverlay";
import { FieldItems } from "../fieldItems";
import { FieldMarchers } from "../fieldMarchers";
import { useFieldViewStore } from "../fieldView";
import { GUIDE_INK } from "../guideInk";
import { SELECTION_COLOR } from "../selectionRing";

/**
 * Tests the short agent field highlight (`show_on_field` default `"highlight"` mode):
 * draws open-top accent-purple arcs (clear of drill-number labels and distinct from selection blue
 * and snap-guide orange) and the "Pointed at by <agent>" badge without touching selection, and
 * clears on the person's next pointer press (even when the 2D overlay is unmounted) or after the
 * auto-clear timeout.
 */

function makeFieldData() {
    const marchers = new FieldMarchers({
        marcherIds: () => [1, 2],
        positionsAt: (_beat, out) => {
            out[0] = 100;
            out[1] = 120;
            out[2] = 200;
            out[3] = 140;
            return true;
        },
    });
    marchers.fill(0);
    const items = new FieldItems(marchers);
    return { marchers, items };
}

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    clearAgentHighlight();
    setSelectedMarchers([]);
    useFieldViewStore.setState({
        zoom: 1,
        panX: 0,
        panY: 0,
        width: 800,
        height: 600,
        turn: 0,
        angle: 0,
    });
});

afterEach(() => {
    vi.useRealTimers();
    cleanup();
    clearAgentHighlight();
});

describe("AgentHighlightOverlay", () => {
    it("draws open-top accent-purple arcs and a badge for highlighted performers and clears on the next click without touching selection", () => {
        const { marchers, items } = makeFieldData();
        const existing = {
            id: 1,
            name: "Alice",
            section: "Trumpet",
            drill_prefix: "T",
            drill_order: 1,
            drill_number: "T1",
            notes: null,
            year: null,
            type: "marcher" as const,
        };
        setSelectedMarchers([existing]);

        render(
            <TolgeeProvider tolgee={tolgee} fallback="">
                <svg>
                    <AgentHighlightRings marchers={marchers} items={items} />
                </svg>
                <AgentHighlightBadge marchers={marchers} items={items} />
            </TolgeeProvider>,
        );

        // Nothing drawn initially
        expect(screen.queryByTestId("agentFieldHighlightRings")).toBeNull();
        expect(screen.queryByTestId("agentFieldHighlightBadge")).toBeNull();

        // Agent points at marcher 2
        act(() => {
            setAgentHighlight([2], "Claude Desktop");
        });

        const rings = screen.getAllByTestId("agentFieldHighlightRing");
        expect(rings).toHaveLength(1);
        const arc = rings[0]!.querySelector("path")!;
        // Uses accent purple (distinct from selection blue and snap-guide orange) open-top arc path
        expect(AGENT_HIGHLIGHT_INK).toBe("var(--color-accent)");
        expect(AGENT_HIGHLIGHT_INK).not.toBe(SELECTION_COLOR);
        expect(AGENT_HIGHLIGHT_INK).not.toBe(GUIDE_INK);
        expect(arc.getAttribute("stroke")).toBe(AGENT_HIGHLIGHT_INK);
        expect(arc.getAttribute("d")).toMatch(/^M .+ A .+ 0 1 1 /);

        const badge = screen.getByTestId("agentFieldHighlightBadge");
        expect(badge.textContent).toContain("Pointed at by Claude Desktop");
        // Selection is untouched
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([1]);

        // Person's next click anywhere clears the highlight
        fireEvent.pointerDown(window);
        expect(useAgentHighlightStore.getState().highlight).toBeNull();
        expect(screen.queryByTestId("agentFieldHighlightRings")).toBeNull();
        expect(screen.queryByTestId("agentFieldHighlightBadge")).toBeNull();
        // Selection still untouched
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([1]);
    });

    it("clears on pointerdown even when the 2D overlay is unmounted, and auto-clears after timeout", () => {
        vi.useFakeTimers();

        // Pointer press clears even with nothing mounted
        setAgentHighlight([1], "Claude Desktop");
        expect(useAgentHighlightStore.getState().highlight).not.toBeNull();
        fireEvent.pointerDown(window);
        expect(useAgentHighlightStore.getState().highlight).toBeNull();

        // Auto-clears after AGENT_HIGHLIGHT_TIMEOUT_MS
        setAgentHighlight([2], "Claude Desktop");
        expect(useAgentHighlightStore.getState().highlight).not.toBeNull();
        vi.advanceTimersByTime(AGENT_HIGHLIGHT_TIMEOUT_MS - 1);
        expect(useAgentHighlightStore.getState().highlight).not.toBeNull();
        vi.advanceTimersByTime(1);
        expect(useAgentHighlightStore.getState().highlight).toBeNull();
    });
});
