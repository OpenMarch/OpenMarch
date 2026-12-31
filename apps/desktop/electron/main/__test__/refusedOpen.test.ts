import { beforeEach, describe, expect, it, vi } from "vitest";
import { createRefusedOpen, type RefusedOpen } from "../refusedOpen";

const TOO_NEW = 426;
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

    it("keeps a refusal while the page is being replaced", () => {
        refused.take();
        refused.pageLeft();
        refused.answer(TOO_NEW);
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(TOO_NEW);
    });

    it("doesn't also send a refusal kept for the next page", () => {
        refused.take();
        refused.keepForNextPage(TOO_NEW);
        refused.answer(TOO_NEW);
        expect(send).not.toHaveBeenCalled();
        expect(refused.take()).toBe(TOO_NEW);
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
