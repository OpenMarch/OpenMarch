import {
    act,
    cleanup,
    render,
    renderHook,
    screen,
    waitFor,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { FieldPointer, StackedItems } from "@/field/editor/fieldEditor";
import { allItemsQueryOptions } from "@/hooks/queries";
import StackedPropPicker, { useStackedPropPicker } from "../StackedPropPicker";

/** The picker a click on overlapping props opens (#870) */

const pointer = { screen: { x: 40, y: 60 }, kind: "mouse" } as FieldPointer;

const stackOf = (patch: Partial<StackedItems> = {}) => ({
    ids: [12, 11, 10],
    at: pointer,
    adds: false,
    choose: vi.fn(),
    isCurrent: () => true,
    ...patch,
});

/** The show's props by marcher id: a name, or null for one known by its drill number */
function open(
    stack: StackedItems,
    {
        names = { 10: "Riser", 11: "Tarp", 12: null } as Record<
            number,
            string | null
        >,
        selected = [] as number[],
    } = {},
) {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(
        allItemsQueryOptions().queryKey,
        Object.entries(names).map(([id, name], i) => ({
            id: i + 1,
            marcher_id: Number(id),
            marcher: {
                id: Number(id),
                name,
                drill_prefix: "PROP",
                drill_order: Number(id),
            },
        })) as never,
    );
    const onClose = vi.fn();
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <QueryClientProvider client={client}>
                <StackedPropPicker
                    stack={stack}
                    selectedIds={selected}
                    onClose={onClose}
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    return { onClose };
}

const entries = () => screen.getAllByRole("menuitemcheckbox");

describe("StackedPropPicker", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(cleanup);

    it("lists the props top first by the names the Props panel shows, in a named menu", () => {
        open(stackOf());
        expect(entries().map((el) => el.textContent)).toEqual([
            "PROP12",
            "Tarp",
            "Riser",
        ]);
        expect(
            screen.getByRole("menu", { name: "Select one of these" }),
        ).toBeTruthy();
    });

    it("tells props with the same name apart by drill number", () => {
        open(stackOf(), { names: { 10: "Riser", 11: "Riser", 12: "Tarp" } });
        expect(entries().map((el) => el.textContent)).toEqual([
            "Tarp",
            "RiserPROP11",
            "RiserPROP10",
        ]);
    });

    it("checks the ones selected", () => {
        open(stackOf(), { selected: [10] });
        expect(entries().map((el) => el.getAttribute("aria-checked"))).toEqual([
            "false",
            "false",
            "true",
        ]);
    });

    it("says it adds or removes when opened with Shift", () => {
        open(stackOf({ adds: true }));
        expect(
            screen.getByRole("menu", { name: "Add or remove one of these" }),
        ).toBeTruthy();
    });

    it("chooses the prop clicked and closes", async () => {
        const stack = stackOf();
        const { onClose } = open(stack);
        await userEvent.click(entries()[1]);
        expect(stack.choose).toHaveBeenCalledExactlyOnceWith(11);
        expect(onClose).toHaveBeenCalled();
    });

    it("is worked from the keyboard: arrows to move, Enter to choose", async () => {
        const stack = stackOf();
        open(stack);
        await waitFor(() =>
            expect(
                screen.getByRole("menu").contains(document.activeElement),
            ).toBe(true),
        );
        await userEvent.keyboard("{ArrowDown}{ArrowDown}{Enter}");
        expect(stack.choose).toHaveBeenCalledExactlyOnceWith(11);
    });

    it("closes on Escape without choosing", async () => {
        const stack = stackOf();
        const { onClose } = open(stack);
        await userEvent.keyboard("{Escape}");
        expect(onClose).toHaveBeenCalled();
        expect(stack.choose).not.toHaveBeenCalled();
    });
});

describe("useStackedPropPicker", () => {
    afterEach(cleanup);

    /** What the field draws, telling its listeners when it changes */
    const drawing = () => {
        const listeners = new Set<() => void>();
        return {
            subscribe(listener: () => void) {
                listeners.add(listener);
                return () => listeners.delete(listener);
            },
            changed: () => act(() => listeners.forEach((l) => l())),
        };
    };
    const picker = () => {
        const marchers = drawing();
        const items = drawing();
        const hook = renderHook(
            (props: { isPlaying: boolean; pageId: number | null }) =>
                useStackedPropPicker({
                    marchers,
                    items,
                    previewing: false,
                    ...props,
                }),
            { initialProps: { isPlaying: false, pageId: 1 } },
        );
        return { ...hook, marchers, items };
    };

    it("takes a press on the field while open, and only closes", () => {
        const { result } = picker();
        expect(result.current.takePress()).toBe(false);
        act(() => result.current.open(stackOf()));
        expect(result.current.stack?.ids).toEqual([12, 11, 10]);
        let taken = false;
        act(() => {
            taken = result.current.takePress();
        });
        expect(taken).toBe(true);
        expect(result.current.stack).toBeNull();
    });

    it("closes when the show plays and when the page changes", () => {
        const { result, rerender } = picker();
        act(() => result.current.open(stackOf()));
        rerender({ isPlaying: true, pageId: 1 });
        expect(result.current.stack).toBeNull();
        rerender({ isPlaying: false, pageId: 1 });
        act(() => result.current.open(stackOf()));
        rerender({ isPlaying: false, pageId: 2 });
        expect(result.current.stack).toBeNull();
    });

    it("closes once its props aren't what's drawn there", () => {
        const { result, marchers, items } = picker();
        let current = true;
        act(() => result.current.open(stackOf({ isCurrent: () => current })));
        items.changed();
        marchers.changed();
        expect(result.current.stack).not.toBeNull();
        current = false;
        items.changed();
        expect(result.current.stack).toBeNull();
    });
});
