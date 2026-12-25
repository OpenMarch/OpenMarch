/**
 * Workers that draw drill chart PDFs (./drillChartPdf.worker.ts), so an
 * export with a chart per marcher draws several at once and the page stays
 * responsive. A worker starts when a PDF is asked for and none is free, up
 * to `maxWorkers`; the rest wait their turn. Workers left idle are stopped.
 */
import type { DrillChartPdfArgs } from "../../src/components/exporting/utils/drillChartPdf";

export type DrillChartPdfRequest = { id: number; args: DrillChartPdfArgs };
export type DrillChartPdfResponse =
    | { id: number; ok: true; pdf: Uint8Array }
    | { id: number; ok: false; error: string };

export interface WorkerLike {
    postMessage(message: DrillChartPdfRequest): void;
    addEventListener(
        type: "message",
        listener: (event: MessageEvent<DrillChartPdfResponse>) => void,
    ): void;
    addEventListener(type: "error", listener: (event: Event) => void): void;
    terminate(): void;
}

interface Job {
    args: DrillChartPdfArgs;
    resolve: (pdf: Uint8Array) => void;
    reject: (error: Error) => void;
}

interface Slot {
    worker: WorkerLike;
    job: Job | null;
    idleTimer: ReturnType<typeof setTimeout> | null;
}

export function createDrillChartPool({
    makeWorker,
    maxWorkers,
    idleMs = 30_000,
}: {
    makeWorker: () => WorkerLike;
    maxWorkers: number;
    idleMs?: number;
}) {
    const slots: Slot[] = [];
    const waiting: Job[] = [];
    let nextId = 1;

    const stop = (slot: Slot) => {
        slot.worker.terminate();
        slots.splice(slots.indexOf(slot), 1);
    };

    const run = (slot: Slot, job: Job) => {
        if (slot.idleTimer) clearTimeout(slot.idleTimer);
        slot.idleTimer = null;
        slot.job = job;
        slot.worker.postMessage({ id: nextId++, args: job.args });
    };

    const finished = (slot: Slot) => {
        slot.job = null;
        const next = waiting.shift();
        if (next) return run(slot, next);
        slot.idleTimer = setTimeout(() => stop(slot), idleMs);
    };

    const start = (): Slot => {
        const slot: Slot = { worker: makeWorker(), job: null, idleTimer: null };
        slot.worker.addEventListener("message", (event) => {
            const job = slot.job;
            if (!job) return;
            if (event.data.ok) job.resolve(event.data.pdf);
            else job.reject(new Error(event.data.error));
            finished(slot);
        });
        // A worker that fails to load or is stopped (iOS can, when memory runs low) fails its
        // PDF rather than leaving the export waiting
        slot.worker.addEventListener("error", (event) => {
            const job = slot.job;
            event.preventDefault?.();
            stop(slot);
            job?.reject(
                new Error(
                    event instanceof ErrorEvent && event.message
                        ? event.message
                        : "The drill chart worker stopped",
                ),
            );
            const next = waiting.shift();
            if (next) run(start(), next);
        });
        slots.push(slot);
        return slot;
    };

    return {
        /** Draws one PDF on a free worker. */
        render(args: DrillChartPdfArgs): Promise<Uint8Array> {
            return new Promise((resolve, reject) => {
                const job: Job = { args, resolve, reject };
                const free = slots.find((slot) => !slot.job);
                if (free) run(free, job);
                else if (slots.length < maxWorkers) run(start(), job);
                else waiting.push(job);
            });
        },
        /** Stops every worker; PDFs still being drawn or waiting fail. */
        dispose() {
            for (const job of waiting.splice(0))
                job.reject(new Error("Export stopped"));
            for (const slot of [...slots]) {
                if (slot.idleTimer) clearTimeout(slot.idleTimer);
                slot.job?.reject(new Error("Export stopped"));
                stop(slot);
            }
        },
        /** Workers running now (for tests). */
        get size() {
            return slots.length;
        },
    };
}
