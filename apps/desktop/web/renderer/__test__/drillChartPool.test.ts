import { describe, expect, it, vi } from "vitest";
import type { DrillChartPdfArgs } from "../../../src/components/exporting/utils/drillChartPdf";
import {
    createDrillChartPool,
    WorkerLoadError,
    type DrillChartPdfRequest,
    type DrillChartPdfResponse,
    type WorkerLike,
} from "../drillChartPool";

/** A worker that answers when the test says so. */
class FakeWorker implements WorkerLike {
    static all: FakeWorker[] = [];
    requests: DrillChartPdfRequest[] = [];
    terminated = false;
    private onMessage: ((e: MessageEvent<DrillChartPdfResponse>) => void)[] =
        [];
    private onError: ((e: Event) => void)[] = [];
    constructor() {
        FakeWorker.all.push(this);
    }
    postMessage(message: DrillChartPdfRequest) {
        this.requests.push(message);
    }
    addEventListener(type: "message" | "error", listener: never) {
        (type === "message" ? this.onMessage : this.onError).push(listener);
    }
    terminate() {
        this.terminated = true;
    }
    private send(data: unknown) {
        for (const l of this.onMessage)
            l({ data } as MessageEvent<DrillChartPdfResponse>);
    }
    loaded() {
        this.send({ ready: true });
    }
    answer(
        response: { ok: true; pdf: Uint8Array } | { ok: false; error: string },
    ) {
        this.send({ id: this.requests.at(-1)!.id, ...response });
    }
    crash() {
        for (const l of this.onError) l(new Event("error"));
    }
}

const args = (drillNumber: string) =>
    ({ drillNumber }) as unknown as DrillChartPdfArgs;
const pdf = (text: string) => new TextEncoder().encode(text);

function setup(maxWorkers = 2) {
    FakeWorker.all = [];
    return createDrillChartPool({
        makeWorker: () => new FakeWorker(),
        maxWorkers,
        idleMs: 1000,
    });
}

describe("drill chart worker pool", () => {
    it("starts a worker per PDF up to the limit, and queues the rest", async () => {
        const pool = setup(2);
        const a = pool.render(args("A1"));
        const b = pool.render(args("A2"));
        const c = pool.render(args("A3"));
        expect(FakeWorker.all).toHaveLength(2);
        const [first, second] = FakeWorker.all;
        expect(first!.requests[0]!.args.drillNumber).toBe("A1");
        expect(second!.requests[0]!.args.drillNumber).toBe("A2");

        first!.answer({ ok: true, pdf: pdf("one") });
        await expect(a).resolves.toEqual(pdf("one"));
        // The free worker takes the waiting PDF
        expect(first!.requests[1]!.args.drillNumber).toBe("A3");
        first!.answer({ ok: false, error: "bad svg" });
        await expect(c).rejects.toThrow("bad svg");
        second!.answer({ ok: true, pdf: pdf("two") });
        await expect(b).resolves.toEqual(pdf("two"));
    });

    it("fails the PDF of a worker that stops, and starts another for the queue", async () => {
        const pool = setup(1);
        const a = pool.render(args("A1"));
        const b = pool.render(args("A2"));
        FakeWorker.all[0]!.loaded();
        FakeWorker.all[0]!.crash();
        const error = await a.catch((e: unknown) => e);
        expect(String(error)).toContain("stopped");
        expect(error).not.toBeInstanceOf(WorkerLoadError);
        expect(FakeWorker.all[0]!.terminated).toBe(true);
        expect(FakeWorker.all).toHaveLength(2);
        FakeWorker.all[1]!.answer({ ok: true, pdf: pdf("two") });
        await expect(b).resolves.toEqual(pdf("two"));
    });

    it("loads a worker's code before anything is drawn, and draws on that worker", async () => {
        const pool = setup(2);
        const ready = pool.prepare();
        expect(FakeWorker.all).toHaveLength(1);
        FakeWorker.all[0]!.loaded();
        await expect(ready).resolves.toBeUndefined();
        await expect(pool.prepare()).resolves.toBeUndefined();
        void pool.render(args("A1"));
        expect(FakeWorker.all).toHaveLength(1);
        expect(FakeWorker.all[0]!.requests).toHaveLength(1);
    });

    it("says when a worker's code can't be loaded", async () => {
        const pool = setup(1);
        const ready = pool.prepare();
        const drawn = pool.render(args("A1"));
        FakeWorker.all[0]!.crash();
        await expect(ready).rejects.toBeInstanceOf(WorkerLoadError);
        await expect(drawn).rejects.toBeInstanceOf(WorkerLoadError);
        expect(pool.size).toBe(0);
    });

    it("waits for slow code, then stops the worker if it's left idle", async () => {
        vi.useFakeTimers();
        try {
            const pool = setup(1);
            const ready = pool.prepare();
            vi.advanceTimersByTime(60_000);
            expect(pool.size).toBe(1);
            FakeWorker.all[0]!.loaded();
            await ready;
            vi.advanceTimersByTime(1000);
            expect(pool.size).toBe(0);
        } finally {
            vi.useRealTimers();
        }
    });

    it("drops running and waiting PDFs when stopped, again and again", async () => {
        const pool = setup(1);
        for (const name of ["first", "second"]) {
            const running = pool.render(args(`${name} 1`));
            const waiting = pool.render(args(`${name} 2`));
            pool.dispose();
            await expect(running).rejects.toThrow("Export stopped");
            await expect(waiting).rejects.toThrow("Export stopped");
            expect(FakeWorker.all.at(-1)!.terminated).toBe(true);
            expect(pool.size).toBe(0);
        }
        // The next export starts at once, on a new worker
        const next = pool.render(args("third 1"));
        const worker = FakeWorker.all.at(-1)!;
        expect(worker.requests.map((r) => r.args.drillNumber)).toEqual([
            "third 1",
        ]);
        worker.answer({ ok: true, pdf: pdf("three") });
        await expect(next).resolves.toEqual(pdf("three"));
    });

    it("stops idle workers", async () => {
        vi.useFakeTimers();
        try {
            const pool = setup(2);
            const a = pool.render(args("A1"));
            FakeWorker.all[0]!.answer({ ok: true, pdf: pdf("one") });
            await a;
            expect(pool.size).toBe(1);
            vi.advanceTimersByTime(1000);
            expect(pool.size).toBe(0);
            expect(FakeWorker.all[0]!.terminated).toBe(true);
        } finally {
            vi.useRealTimers();
        }
    });
});
