import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import type { ShortcutOverrides } from "@/shortcuts/keymap";
import { useUiActionHandlers } from "@/shortcuts/handlers/useUiActionHandlers";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { useTempoModeKeys } from "../useTempoModeKeys";
import { useTempoModeStore } from "../tempoModeStore";

// Tablet 3.5 (#888): tempo mode's key guard belongs to the timeline panel, not the Edit music
// button, which the touch transport doesn't show. Shift+T is the `toggleTempoMode` action's key
// (#1493), so it can be changed in Settings like any other.

const Handlers = () => {
    useUiActionHandlers();
    return null;
};
const Panel = () => {
    useTempoModeKeys();
    return null;
};

const renderEditor = (overrides: ShortcutOverrides = {}) =>
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TolgeeProvider tolgee={tolgee}>
                <ShortcutDispatcher overrides={overrides} />
                <Handlers />
                <Panel />
            </TolgeeProvider>
        </QueryClientProvider>,
    );

const press = (key: string, init: KeyboardEventInit = {}) =>
    act(() => {
        fireEvent.keyDown(document.body, {
            key,
            code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
            ...init,
        });
    });
const shiftT = (init: KeyboardEventInit = {}) =>
    press("T", { shiftKey: true, ...init });
const on = () => useTempoModeStore.getState().on;

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    useShortcutOverridesStore.setState({ overrides: {} });
    document
        .querySelectorAll("[data-test-layer]")
        .forEach((layer) => layer.remove());
    act(() => {
        useTempoModeStore.getState().setOn(false);
    });
});

/** An open dialog or menu, as Radix draws one */
const openLayer = (role: string) => {
    const layer = document.createElement("div");
    layer.setAttribute("role", role);
    layer.setAttribute("data-state", "open");
    layer.setAttribute("data-test-layer", "");
    document.body.appendChild(layer);
    return layer;
};

describe("Edit music's keys", () => {
    it("Shift+T turns tempo mode on and off", () => {
        renderEditor();
        expect(on()).toBe(false);
        shiftT();
        expect(on()).toBe(true);
        shiftT();
        expect(on()).toBe(false);
    });

    it("ignores a held Shift+T, and leaves it to an open dialog or menu", () => {
        renderEditor();
        shiftT({ repeat: true });
        expect(on()).toBe(false);
        for (const role of ["dialog", "menu"]) {
            const layer = openLayer(role);
            shiftT();
            layer.remove();
            expect(on(), role).toBe(false);
        }
    });

    it("turns tempo mode on and off with the key it's rebound to, and no longer with Shift+T (#1493)", () => {
        renderEditor({ toggleTempoMode: ["Shift+M"] });
        shiftT();
        expect(on()).toBe(false);
        press("M", { shiftKey: true });
        expect(on()).toBe(true);
    });

    it("guards the keys while tempo mode is on: other keys don't reach the app's own handlers", () => {
        renderEditor();
        const later = vi.fn();
        window.addEventListener("keydown", later);
        try {
            // Delete isn't a key tempo mode leaves on
            press("Delete");
            expect(later).toHaveBeenCalledTimes(1);
            act(() => {
                useTempoModeStore.getState().setOn(true);
            });
            press("Delete");
            expect(later).toHaveBeenCalledTimes(1);
            // Navigation still goes through (E is Next page), and Fit (Shift+Z), which tempo
            // mode's own transport offers
            press("e");
            press("Z", { shiftKey: true });
            expect(later).toHaveBeenCalledTimes(3);
        } finally {
            window.removeEventListener("keydown", later);
        }
    });

    it("lets a rebound tap tempo key through the guard, and no longer T (#1493)", () => {
        useShortcutOverridesStore.setState({ overrides: { tapTempo: ["Y"] } });
        renderEditor({ tapTempo: ["Y"] });
        act(() => {
            useTempoModeStore.getState().setOn(true);
        });
        const later = vi.fn();
        window.addEventListener("keydown", later);
        try {
            press("t");
            expect(later).not.toHaveBeenCalled();
            press("y");
            expect(later).toHaveBeenCalledTimes(1);
        } finally {
            window.removeEventListener("keydown", later);
        }
    });

    it("isn't left installed after the panel goes away", () => {
        const { unmount } = renderEditor();
        act(() => {
            useTempoModeStore.getState().setOn(true);
        });
        unmount();
        const later = vi.fn();
        window.addEventListener("keydown", later);
        try {
            press("Delete");
            expect(later).toHaveBeenCalledTimes(1);
        } finally {
            window.removeEventListener("keydown", later);
        }
    });
});
