import { beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "../../../src/global/singletons/Tolgee";
import { WORKER_ERRORS } from "../../protocol";
import {
    alreadyAgreed,
    flushOnceSettled,
    leaveDecision,
    leaveQuestion,
} from "../leave";

beforeAll(async () => {
    await tolgee.run();
});

describe("leaveDecision", () => {
    it("goes ahead when the latest changes are stored", () => {
        expect(
            leaveDecision({
                storedInBrowser: true,
                changedInPage: true,
                flush: { safe: true },
            }),
        ).toEqual({ ask: false });
    });
    it("asks when storing failed, e.g. the disk is full", () => {
        const decision = leaveDecision({
            storedInBrowser: true,
            changedInPage: false,
            flush: { safe: false, error: "QuotaExceededError" },
        });
        expect(decision).toEqual({
            ask: true,
            reason: "unsaved",
            error: "QuotaExceededError",
        });
        expect(leaveQuestion(decision)).toMatch(/QuotaExceededError/);
    });
    it("asks when the worker didn't answer", () => {
        const decision = leaveDecision({
            storedInBrowser: true,
            changedInPage: false,
            flush: null,
        });
        expect(decision).toEqual({ ask: true, reason: "unsaved", error: null });
        expect(leaveQuestion(decision)).toMatch(/didn't answer/);
    });
    it("asks in a memory-only tab with changes, and only then", () => {
        expect(
            leaveDecision({
                storedInBrowser: false,
                changedInPage: true,
                flush: null,
            }),
        ).toEqual({ ask: true, reason: "memory" });
        expect(
            leaveDecision({
                storedInBrowser: false,
                changedInPage: false,
                flush: null,
            }),
        ).toEqual({ ask: false });
        expect(
            leaveDecision({
                storedInBrowser: true,
                changedInPage: true,
                flush: { safe: false, memoryOnly: true },
            }).ask,
        ).toBe(true);
    });
});

describe("alreadyAgreed", () => {
    it("holds only for the changes the person agreed to lose", () => {
        const flush = { safe: false, error: "full", changes: 4 };
        expect(alreadyAgreed(undefined, flush)).toBe(false);
        expect(alreadyAgreed({ count: 4 }, flush)).toBe(true);
        expect(alreadyAgreed({ count: 3 }, flush)).toBe(false);
        expect(alreadyAgreed({ count: null }, flush)).toBe(false);
        expect(alreadyAgreed({ count: null }, null)).toBe(true);
    });
});

describe("flushOnceSettled", () => {
    it("lets an edit that's being saved finish", async () => {
        const flush = vi
            .fn()
            .mockResolvedValueOnce({
                safe: false,
                error: WORKER_ERRORS.midChange.messageKey,
            })
            .mockResolvedValue({ safe: true });
        expect(await flushOnceSettled(flush)).toEqual({ safe: true });
        expect(flush).toHaveBeenCalledTimes(2);
    });

    it("reports any other problem at once", async () => {
        const full = { safe: false, error: "QuotaExceededError" };
        const flush = vi.fn().mockResolvedValue(full);
        expect(await flushOnceSettled(flush)).toBe(full);
        expect(flush).toHaveBeenCalledOnce();
    });
});
