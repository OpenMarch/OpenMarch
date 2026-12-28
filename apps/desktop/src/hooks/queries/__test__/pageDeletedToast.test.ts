import { describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { describeDbTests, schema } from "@/test/base";
import {
    getLatestUndoEntryToken,
    onSavePendingTyping,
    performHistoryAction,
    transactionWithHistory,
} from "@/db-functions";
import { setHistoryPerformer } from "@/shortcuts/handlers/historyQueue";
import { pageDeletedToastOptions } from "../usePages";
import { ACTION_TOAST_DURATION_MS } from "@/components/ui/toastDurations";

describe("the page-deleted toast", () => {
    it("stays long enough to reach its Undo button", () => {
        const options = pageDeletedToastOptions("token");
        expect(options.duration).toBe(ACTION_TOAST_DURATION_MS);
        expect(options.duration).toBeGreaterThanOrEqual(4000);
        expect(options.action.onClick).toBeTypeOf("function");
    });
});

describeDbTests("the page-deleted toast's Undo", (it) => {
    it.for([
        { typing: false, title: "undoes the deletion" },
        { typing: true, title: "leaves typing that wasn't saved yet alone" },
    ])("$title", async ({ typing }, { db }) => {
        const edit = (duration: number) =>
            transactionWithHistory(db, "edit", async (tx) => {
                await tx
                    .insert(schema.beats)
                    .values({ duration, position: duration });
            });
        const undone = vi.fn();
        const unavailable = vi.spyOn(toast, "info").mockReturnValue("");
        const uninstall = setHistoryPerformer(async (direction) => {
            await performHistoryAction(direction, db);
            undone();
            return true;
        });
        await edit(1);
        const token = await getLatestUndoEntryToken(db);
        let pending = typing;
        const stop = onSavePendingTyping(() => {
            if (!pending) return null;
            pending = false;
            return edit(2);
        });
        try {
            pageDeletedToastOptions(token).action.onClick();
            await vi.waitFor(() =>
                expect(
                    undone.mock.calls.length + unavailable.mock.calls.length,
                ).toBe(1),
            );
            expect(undone).toHaveBeenCalledTimes(typing ? 0 : 1);
        } finally {
            stop();
            uninstall();
            unavailable.mockRestore();
        }
    });
});
