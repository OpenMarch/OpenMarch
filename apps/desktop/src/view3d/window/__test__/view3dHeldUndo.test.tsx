import { fireEvent, render, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { registerActionHandler } from "@/shortcuts/registry";
import { useView3dPlaybackRequests } from "@/view3d/sync/useView3dPublisher";
import View3dShortcuts from "../View3dShortcuts";

type Request = { action: unknown; release?: unknown; repeat?: unknown };

const originalElectron = window.electron;

afterEach(() => {
    window.electron = originalElectron;
});

describe("a held undo key in the 3D View window", () => {
    it("undoes once while the undo before it is running, as in the editor", () => {
        const sent: Request[] = [];
        (window as unknown as { view3d: unknown }).view3d = {
            requestPlayback: (
                action: unknown,
                release?: boolean,
                repeat?: boolean,
            ) => sent.push({ action, release, repeat }),
        };
        const view = render(<View3dShortcuts />);
        const press = { key: "z", code: "KeyZ", ctrlKey: true };
        fireEvent.keyDown(window, press);
        for (let i = 0; i < 10; i++)
            fireEvent.keyDown(window, { ...press, repeat: true });
        view.unmount();
        expect(sent).toHaveLength(11);

        // The editor's side: its undo skips repeats while one is pending
        let pending = 0;
        const run = vi.fn(() => void pending++);
        const unregister = registerActionHandler("performUndo", {
            run,
            isEnabled: () => true,
            ignoresRepeat: () => pending > 0,
        });
        let onRequest: ((request: Request) => void) | undefined;
        window.electron = {
            onView3dPlaybackRequest: (cb: (request: Request) => void) => {
                onRequest = cb;
                return () => (onRequest = undefined);
            },
        } as unknown as Window["electron"];
        const editor = renderHook(() => useView3dPlaybackRequests());
        sent.forEach((request) => onRequest?.(request));
        expect(run).toHaveBeenCalledTimes(1);

        // Once that undo is done, the held key's next repeat undoes again
        pending = 0;
        onRequest?.(sent[1]!);
        expect(run).toHaveBeenCalledTimes(2);
        editor.unmount();
        unregister();
    });
});
