// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRefusedOpen, type RefusedOpen } from "../refusedOpen";

const TOO_NEW = 426;
const NO_PERMISSION = 403;
const STOPPED = 499;

describe("createRefusedOpen", () => {
    const send = vi.fn();
    let refused: RefusedOpen;

    beforeEach(() => {
        send.mockClear();
        refused = createRefusedOpen(send, (status) => status === STOPPED);
    });

    it("keeps a refusal from before the page loaded, and gives it out once", () => {
        refused.answer(TOO_NEW);
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(TOO_NEW);
        expect(refused.take()).toBeNull();
    });

    it("sends a refusal to a page that has loaded", () => {
        refused.take();
        refused.answer(TOO_NEW);
        expect(send).toHaveBeenCalledExactlyOnceWith(TOO_NEW);
        expect(refused.take()).toBeNull();
    });

    it("keeps a refusal while the page reloads, out of reach of the page that leaves", () => {
        refused.take();
        refused.pageLeaves();
        refused.answer(TOO_NEW);
        expect(refused.take()).toBeNull();
        refused.pageReplaced();
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(TOO_NEW);
    });

    it("keeps a refusal for a page that loads on its own, such as after an error", () => {
        refused.take();
        refused.pageReplaced();
        refused.answer(TOO_NEW);
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(TOO_NEW);
    });

    it("says why a refusal closed the open show, once", () => {
        refused.take();
        refused.keepForNextPage(TOO_NEW);
        refused.pageLeaves();
        refused.answer(TOO_NEW);
        refused.pageReplaced();
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(TOO_NEW);
        expect(refused.take()).toBeNull();
    });

    // The next open in the queue starts before the last one answers
    it.each([200, STOPPED])(
        "drops a refusal when the open queued after it ends with %i",
        (status) => {
            refused.forget();
            refused.forget();
            refused.answer(TOO_NEW);
            refused.answer(status);
            expect(refused.take()).toBeNull();
        },
    );

    it("says why the last of two shows was refused, when the first closed the open show", () => {
        refused.take();
        refused.forget();
        refused.keepForNextPage(TOO_NEW);
        refused.pageLeaves();
        refused.forget();
        refused.answer(TOO_NEW);
        refused.answer(NO_PERMISSION);
        refused.pageReplaced();
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(NO_PERMISSION);
    });

    it("says nothing for a show that opened, or a status said elsewhere", () => {
        refused.answer(200);
        refused.answer(STOPPED);
        expect(refused.take()).toBeNull();
        refused.answer(STOPPED);
        expect(send).not.toHaveBeenCalled();
    });

    it("forgets a refusal when another open starts", () => {
        refused.answer(TOO_NEW);
        refused.forget();
        expect(refused.take()).toBeNull();
    });
});
