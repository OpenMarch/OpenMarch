// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { queueOpen } from "../openShow";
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

    describe("with shows opened together", () => {
        /** Queues opens as the app does: each forgets, may close the open show, then answers */
        const openTogether = (
            ...shows: {
                status: number;
                reloads?: boolean;
                explain?: boolean;
                until?: Promise<void>;
            }[]
        ) =>
            shows.map(({ status, reloads, explain = true, until }, index) =>
                queueOpen(
                    `/show-${index}.dots`,
                    async () => {
                        refused.forget();
                        await until;
                        if (reloads) refused.pageLeaves();
                        return status;
                    },
                    explain ? refused.answer : undefined,
                ),
            );

        it("explains the last, when the first closed the open show", async () => {
            refused.take();
            await Promise.all(
                openTogether(
                    { status: TOO_NEW, reloads: true },
                    { status: NO_PERMISSION },
                ),
            );
            refused.pageReplaced();
            expect(send).not.toHaveBeenCalled();
            expect(refused.take()).toBe(NO_PERMISSION);
        });

        it.each([
            { status: 200, reloads: true },
            { status: 200, reloads: true, explain: false },
            { status: STOPPED },
        ])("drops a refusal when the next ends with %o", async (next) => {
            await Promise.all(openTogether({ status: TOO_NEW }, next));
            refused.pageReplaced();
            expect(refused.take()).toBeNull();
            expect(send).not.toHaveBeenCalled();
        });

        it("doesn't explain the first to a page that loads while the next one asks something", async () => {
            let cancel = () => {};
            const asking = new Promise<void>((resolve) => (cancel = resolve));
            const [first, next] = openTogether(
                { status: TOO_NEW },
                { status: STOPPED, until: asking },
            );
            await first;
            expect(refused.take()).toBeNull();
            cancel();
            await next;
            expect(send).not.toHaveBeenCalled();
        });

        it("explains a show the app was already opening on its own, once", async () => {
            const open = async () => TOO_NEW;
            await Promise.all([
                queueOpen("/last-show.dots", open),
                queueOpen("/last-show.dots", open, refused.answer),
            ]);
            expect(refused.take()).toBe(TOO_NEW);
            await queueOpen("/last-show.dots", open);
            expect(send).not.toHaveBeenCalled();
        });
    });
});
