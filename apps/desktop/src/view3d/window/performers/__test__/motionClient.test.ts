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

    /**
     * Answers as `motion.worker.ts` does: one request at a time, each taking
     * `takesMs`; one cancelled before its turn is dropped with a word, one
     * cancelled after it is finished and delivered all the same.
     */
    const work = (w: FakeWorker, takesMs: number) => {
        const waiting: number[] = [];
        let busy = false;
        const next = () => {
            const id = waiting.shift();
            busy = id !== undefined;
            if (id === undefined || takesMs === Infinity) return;
            setTimeout(() => {
                w.answer(id, { reply: reply(id) });
                next();
            }, takesMs);
        };
        w.postMessage = (m) => {
            w.sent.push(m);
            if (m.op !== "cancel") {
                waiting.push(m.id);
                if (!busy) next();
                return;
            }
            const i = waiting.indexOf(m.id);
            if (i < 0) return;
            waiting.splice(i, 1);
            setTimeout(() => w.answer(m.id, { cancelled: true }), 1);
        };
    };

    it.each([5_000, 17_000, 59_000])(
        "takes a worker stuck on a download for hung on time, though it confirms what edits cancel (every %i ms)",
        async (everyMs) => {
            let ended = 0;
            const start = Date.now();
            client.start();
            work(workers[0], Infinity);
            workers[0].terminate.mockImplementation(
                () => (ended = Date.now() - start),
            );
            editFor(SILENT_MS * 2, everyMs);
            await vi.advanceTimersByTimeAsync(0);
            expect(ended).toBe(SILENT_MS);
        },
    );

    it("doesn't take a refusal for work while more is owed", () => {
        const a = client.row(ROW);
        a.catch(() => undefined);
        client.row(ROW).catch(() => undefined);
        const [w] = workers;
        vi.advanceTimersByTime(SILENT_MS - 1);
        w.answer(w.sent[0].id, { error: "no clip" });
        vi.advanceTimersByTime(1);
        expect(w.terminate).toHaveBeenCalledTimes(1);
    });

    it.each([
        [5_000, 45_000],
        [17_000, 45_000],
        [17_000, 20_000],
        [59_000, 59_000],
    ])(
        "keeps a slow worker whose bakes edits keep replacing (every %i ms, %i ms a bake)",
        async (everyMs, takesMs) => {
            client.start();
            work(workers[0], takesMs);
            const refused = editFor(SILENT_MS * 10, everyMs);
            await vi.advanceTimersByTimeAsync(SILENT_MS * 3);
            expect(workers[0].terminate).not.toHaveBeenCalled();
            expect(refused).toEqual([]);
            expect(vi.getTimerCount()).toBe(0);
        },
    );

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
