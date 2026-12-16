import { cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { runFieldHistory } from "@/field/three/fieldHistory";
import { runAction } from "../../registry";
import { useHistoryActionHandlers } from "../useHistoryActionHandlers";

/**
 * Undo and Redo: the same action runs from a key or a field finger tap (tablet plan 1.6); a
 * tap's run also says "Undone"/"Redone" when the step did something.
 */

const mocks = vi.hoisted(() => ({
    perform: vi.fn<(request: unknown) => Promise<{ nothingToDo: boolean }>>(),
}));

vi.mock("@/hooks/queries/useHistory", () => ({
    usePerformHistoryAction: () => ({ mutateAsync: mocks.perform }),
}));
vi.mock("@/hooks/useDatabaseReady", () => ({ useDatabaseReady: () => true }));
vi.mock("@tolgee/react", () => ({
    useTranslate: () => ({ t: (key: string) => key }),
}));
vi.mock("sonner", () => ({
    toast: Object.assign(vi.fn(), { warning: vi.fn() }),
}));

describe("useHistoryActionHandlers", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        mocks.perform.mockResolvedValue({ nothingToDo: false });
        renderHook(() => useHistoryActionHandlers());
    });
    afterEach(cleanup);

    it("a finger tap undoes through the action and says Undone", async () => {
        runFieldHistory("undo");
        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith("touch.undone", {
                duration: 1200,
            }),
        );
        // With what the user had when the press was queued (fork #1547)
        expect(mocks.perform).toHaveBeenCalledExactlyOnceWith({
            direction: "undo",
            issued: expect.objectContaining({ selection: "" }),
        });
    });

    it("a finger tap redoes through the action and says Redone", async () => {
        runFieldHistory("redo");
        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith("touch.redone", {
                duration: 1200,
            }),
        );
        // With what the user had when the press was queued (fork #1547)
        expect(mocks.perform).toHaveBeenCalledExactlyOnceWith({
            direction: "redo",
            issued: expect.objectContaining({ selection: "" }),
        });
    });

    it("the action without the tap's argument (a key, a button) says nothing new", async () => {
        expect(runAction("performUndo")).toBe(true);
        await waitFor(() => expect(mocks.perform).toHaveBeenCalledOnce());
        await Promise.resolve();
        expect(toast).not.toHaveBeenCalled();
    });

    it("a tap with nothing to undo says so, quietly", async () => {
        mocks.perform.mockResolvedValue({ nothingToDo: true });
        runFieldHistory("undo");
        await waitFor(() =>
            expect(toast).toHaveBeenCalledWith("actions.edit.noUndoAvailable", {
                duration: 1500,
            }),
        );
        expect(toast.warning).not.toHaveBeenCalled();
    });

    it("a key press with nothing to undo does nothing: the title bar's Undo is greyed out", async () => {
        mocks.perform.mockResolvedValue({ nothingToDo: true });
        expect(runAction("performUndo")).toBe(true);
        await waitFor(() => expect(mocks.perform).toHaveBeenCalledOnce());
        await new Promise((r) => setTimeout(r, 0));
        expect(toast).not.toHaveBeenCalled();
        expect(toast.warning).not.toHaveBeenCalled();
    });
});
