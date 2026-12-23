/**
 * The window's side of the motion worker: every way it can fail refuses what
 * was asked, so the 3D View goes on with its own thread, and closing ends it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    MotionClient,
    SILENT_MS,
    type MotionWorkerLike,
} from "../marchers/motionClient";
import type {
    BakeRequest,
    MotionReply,
    MotionRequest,
    RowRequest,
} from "../marchers/motionProtocol";

class FakeWorker implements MotionWorkerLike {
    onmessage: MotionWorkerLike["onmessage"] = null;
    onerror: MotionWorkerLike["onerror"] = null;
    onmessageerror: MotionWorkerLike["onmessageerror"] = null;
    readonly sent: MotionRequest[] = [];
    postMessage(m: MotionRequest) {
        this.sent.push(m);
    }
    terminate = vi.fn();
    answer(
        id: number,
        res: { reply: MotionReply } | { error: string } | { cancelled: true },
    ) {
        this.onmessage?.({ data: { id, ...res } } as MessageEvent);
    }
}

const BAKE = {} as BakeRequest;
const ROW = {} as RowRequest;
const reply = (n: number) => ({ rows: null, entries: [], n }) as never;

describe("the motion worker's client", () => {
    let workers: FakeWorker[];
    let client: MotionClient;
    beforeEach(() => {
        vi.useFakeTimers();
        workers = [];
        client = new MotionClient(() => {
            workers.push(new FakeWorker());
            return workers.at(-1)!;
        });
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it("gives each request its own answer, from one worker", async () => {
        client.start();
        const a = client.row(ROW);
        const b = client.row(ROW);
        const [w] = workers;
        w.answer(w.sent[1].id, { reply: reply(2) });
        w.answer(w.sent[0].id, { reply: reply(1) });
        expect(await a).toEqual(reply(1));
        expect(await b).toEqual(reply(2));
        expect(workers).toHaveLength(1);
    });

    it("refuses only the request the worker couldn't do", async () => {
        const a = client.row(ROW);
        const [w] = workers;
        w.answer(w.sent[0].id, { error: "no clip" });
        await expect(a).rejects.toThrow("no clip");
        const b = client.row(ROW);
        w.answer(w.sent[1].id, { reply: reply(1) });
        await expect(b).resolves.toEqual(reply(1));
    });

    it("refuses everything when no worker starts, without trying again", async () => {
        const create = vi.fn(() => {
            throw new Error("blocked");
        });
        const none = new MotionClient(create);
        none.start();
        await expect(none.row(ROW)).rejects.toThrow("blocked");
        await expect(none.bake(BAKE).reply).rejects.toThrow("blocked");
        expect(create).toHaveBeenCalledTimes(1);
    });

    it("refuses what's asked and what comes later once the worker crashes", async () => {
        const a = client.bake(BAKE).reply;
        const b = client.row(ROW);
        workers[0].onerror?.({ message: "out of memory" } as ErrorEvent);
        await expect(a).rejects.toThrow("out of memory");
        await expect(b).rejects.toThrow("out of memory");
        await expect(client.row(ROW)).rejects.toThrow("out of memory");
        expect(workers).toHaveLength(1);
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    });

    it("takes a worker for hung when it owes an answer and stays silent", async () => {
        const a = client.row(ROW);
        const b = client.row(ROW);
        const refused = expect(b).rejects.toThrow("no answer");
        const [w] = workers;
        vi.advanceTimersByTime(SILENT_MS - 1);
        w.answer(w.sent[0].id, { reply: reply(1) });
        await a;
        vi.advanceTimersByTime(SILENT_MS - 1);
        expect(w.terminate).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1);
        await refused;
        expect(w.terminate).toHaveBeenCalledTimes(1);
    });

    it("never takes an idle worker for hung", async () => {
        const a = client.row(ROW);
        const [w] = workers;
        w.answer(w.sent[0].id, { reply: reply(1) });
        await a;
        vi.advanceTimersByTime(SILENT_MS * 10);
        expect(w.terminate).not.toHaveBeenCalled();
        expect(vi.getTimerCount()).toBe(0);
    });

    /** Edits every `everyMs`, each letting its bake go for the next, as `useMarcherBake` does. */
    const editFor = (
        ms: number,
        everyMs: number,
        onAsk?: (w: FakeWorker) => void,
    ) => {
        const refused: string[] = [];
        let cancel = () => {};
        for (let t = 0; t < ms; t += everyMs) {
            cancel();
            const asked = client.bake(BAKE);
            asked.reply.catch((e: Error) => refused.push(e.message));
            cancel = asked.cancel;
            onAsk?.(workers[0]);
            vi.advanceTimersByTime(everyMs);
        }
        return refused;
    };

    it.each([5_000, 17_000, 59_000])(
        "takes a silent worker for hung on time however often edits replace the bake (every %i ms)",
        async (everyMs) => {
            let ended = 0;
            const start = Date.now();
            client.start();
            workers[0].terminate.mockImplementation(
                () => (ended = Date.now() - start),
            );
            const refused = editFor(SILENT_MS * 2, everyMs);
            await vi.advanceTimersByTimeAsync(0);
            expect(ended).toBe(SILENT_MS);
            expect(workers).toHaveLength(1);
            // the one asked for last, and every one after it, is refused: this thread bakes
            expect(refused.length).toBeGreaterThan(0);
        },
    );

    it("takes a silent worker for hung though nobody waits for its answer any more", () => {
        client.bake(BAKE).cancel();
        vi.advanceTimersByTime(SILENT_MS);
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);
    });

    it("keeps a worker that answers late, or says what it dropped, through steady edits", () => {
        let last: number | null = null;
        const refused = editFor(SILENT_MS * 10, 17_000, (w) => {
            // the bake before this one was at work when it was let go: its answer comes now
            if (last !== null) {
                const n = w.sent.length;
                w.answer(
                    last,
                    n % 2 ? { reply: reply(n) } : { cancelled: true },
                );
            }
            last = w.sent.at(-1)!.id;
        });
        expect(workers[0].terminate).not.toHaveBeenCalled();
        expect(refused).toEqual([]);
    });

    it("tells the worker when nobody waits for a bake any more", () => {
        const { cancel } = client.bake(BAKE);
        cancel();
        cancel();
        const [w] = workers;
        expect(w.sent.map((m) => m.op)).toEqual(["bake", "cancel"]);
        expect(w.sent[1].id).toBe(w.sent[0].id);
        w.answer(w.sent[0].id, { cancelled: true });
        expect(vi.getTimerCount()).toBe(0);
    });

    it("ends the worker when closed, and starts another if it's needed again", async () => {
        const a = client.row(ROW);
        client.close();
        await expect(a).rejects.toThrow("closed");
        expect(workers[0].terminate).toHaveBeenCalledTimes(1);
        expect(vi.getTimerCount()).toBe(0);
        // React's strict mode closes and opens a view once
        void client.row(ROW).catch(() => undefined);
        expect(workers).toHaveLength(2);
    });
});
