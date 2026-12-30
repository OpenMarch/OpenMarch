import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, renderHook } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import {
    actionDisabledReason,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { usePageDeleteCommands } from "../usePageDeleteCommands";

/**
 * #1500, part 2: the page box menu's Delete page and Delete page and its moves are commands, on
 * the selected page. They run the menu's own deletes, and are off, saying why, on the first page,
 * while playing and in Record mode.
 */

const state = vi.hoisted(() => ({
    page: { id: 7, previousPageId: 3 } as {
        id: number;
        previousPageId: number | null;
    } | null,
}));
vi.mock("@/context/SelectedPageContext", () => ({
    useSelectedPage: () => ({ selectedPage: state.page }),
}));

const IDS = ["pageDelete", "pageDeleteWithMoves"] as const;

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    state.page = { id: 7, previousPageId: 3 };
});

const mount = (isPlaying = false) => {
    const onDeleteFlag = vi.fn();
    const onDeleteWithMoves = vi.fn();
    const client = new QueryClient();
    renderHook(
        () =>
            usePageDeleteCommands({
                isPlaying,
                onDeleteFlag,
                onDeleteWithMoves,
            }),
        {
            wrapper: ({ children }: { children: ReactNode }) =>
                createElement(QueryClientProvider, { client }, children),
        },
    );
    return { onDeleteFlag, onDeleteWithMoves };
};

const run = (id: (typeof IDS)[number]) => {
    let ran = false;
    act(() => {
        ran = runAction(id);
    });
    return ran;
};

describe("the page deletes as commands", () => {
    it("each runs the menu's delete on the selected page", () => {
        const { onDeleteFlag, onDeleteWithMoves } = mount();
        expect(run("pageDelete")).toBe(true);
        expect(onDeleteFlag.mock.calls).toEqual([[7]]);
        expect(onDeleteWithMoves).not.toHaveBeenCalled();

        expect(run("pageDeleteWithMoves")).toBe(true);
        expect(onDeleteWithMoves.mock.calls).toEqual([[7]]);
        expect(onDeleteFlag).toHaveBeenCalledTimes(1);
    });

    it("are off on the first page, where the menu never opens, and say why", () => {
        state.page = { id: 0, previousPageId: null };
        const { onDeleteFlag, onDeleteWithMoves } = mount();
        for (const id of IDS) {
            expect(isActionEnabled(id)).toBe(false);
            expect(actionDisabledReason(id)).toBe(
                "Not on the first page, the start of the show",
            );
            expect(run(id)).toBe(false);
        }
        expect(onDeleteFlag).not.toHaveBeenCalled();
        expect(onDeleteWithMoves).not.toHaveBeenCalled();
    });

    it("are off while the show plays, and say why", () => {
        const { onDeleteFlag } = mount(true);
        for (const id of IDS) {
            expect(isActionEnabled(id)).toBe(false);
            expect(actionDisabledReason(id)).toBe("Pause to delete a page.");
        }
        expect(run("pageDelete")).toBe(false);
        expect(onDeleteFlag).not.toHaveBeenCalled();
    });

    it("are off with no page selected", () => {
        state.page = null;
        mount();
        for (const id of IDS) expect(isActionEnabled(id)).toBe(false);
    });

    it("are off in Record mode, which makes the timeline inert, and say why", () => {
        mount();
        act(() => {
            useRecordPathStore.setState({ phase: "armed" });
        });
        try {
            for (const id of IDS) {
                expect(isActionEnabled(id)).toBe(false);
                expect(actionDisabledReason(id)).toBe(
                    "Not in Record mode — select Done to go back",
                );
            }
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
        for (const id of IDS) expect(isActionEnabled(id)).toBe(true);
    });
});
