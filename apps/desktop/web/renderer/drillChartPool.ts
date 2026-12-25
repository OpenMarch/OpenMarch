/**
 * Workers that draw PDFs: drill charts (./drillChartPdf.worker.ts) and
 * coordinate sheets (./coordinateSheetPdf.worker.ts), so an export with a
 * PDF per marcher draws several at once and the page stays responsive. A
 * worker starts when a PDF is asked for and none is free, up to
 * `maxWorkers`; the rest wait their turn. Workers left idle are stopped.
 */
import type { DrillChartPdfArgs } from "../../src/components/exporting/utils/drillChartPdf";

export type PdfWorkerRequest<Args> = { id: number; args: Args };
export type DrillChartPdfRequest = PdfWorkerRequest<DrillChartPdfArgs>;
export type DrillChartPdfResponse =
    | { id: number; ok: true; pdf: Uint8Array }
    | { id: number; ok: false; error: string };

export interface WorkerLike<Args = DrillChartPdfArgs> {
    postMessage(message: PdfWorkerRequest<Args>): void;
    addEventListener(
        type: "message",
        listener: (event: MessageEvent<DrillChartPdfResponse>) => void,
    ): void;
    addEventListener(type: "error", listener: (event: Event) => void): void;
    terminate(): void;
}

interface Job<Args> {
    args: Args;
    resolve: (pdf: Uint8Array) => void;
    reject: (error: Error) => void;
}

interface Slot<Args> {
    worker: WorkerLike<Args>;
    job: Job<Args> | null;
    idleTimer: ReturnType<typeof setTimeout> | null;
}

export function createDrillChartPool<Args = DrillChartPdfArgs>({
    makeWorker,
    maxWorkers,
    idleMs = 30_000,
}: {
    makeWorker: () => WorkerLike<Args>;
    maxWorkers: number;
    idleMs?: number;
}) {
    const slots: Slot<Args>[] = [];
    const waiting: Job<Args>[] = [];
    let nextId = 1;

    const stop = (slot: Slot<Args>) => {
        slot.worker.terminate();
        slots.splice(slots.indexOf(slot), 1);
    };

    const run = (slot: Slot<Args>, job: Job<Args>) => {
        if (slot.idleTimer) clearTimeout(slot.idleTimer);
        slot.idleTimer = null;
        slot.job = job;
        slot.worker.postMessage({ id: nextId++, args: job.args });
    };

    const finished = (slot: Slot<Args>) => {
        slot.job = null;
        const next = waiting.shift();
        if (next) return run(slot, next);
        slot.idleTimer = setTimeout(() => stop(slot), idleMs);
    };

    const start = (): Slot<Args> => {
        const slot: Slot<Args> = {
            worker: makeWorker(),
            job: null,
            idleTimer: null,
        };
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
                        : "The PDF worker stopped",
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
        render(args: Args): Promise<Uint8Array> {
            return new Promise((resolve, reject) => {
                const job: Job<Args> = { args, resolve, reject };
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
