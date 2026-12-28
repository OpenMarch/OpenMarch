/**
 * Workers that draw drill chart PDFs (./drillChartPdf.worker.ts), so an
 * export with a chart per marcher draws several at once and the page stays
 * responsive. A worker starts when a PDF is asked for and none is free, up
 * to `maxWorkers`; the rest wait their turn. Workers left idle are stopped.
 */
import type { DrillChartPdfArgs } from "../../src/components/exporting/utils/drillChartPdf";

export type DrillChartPdfRequest = { id: number; args: DrillChartPdfArgs };
export type DrillChartPdfResponse =
    /** Sent once, when the worker's code has loaded */
    | { ready: true }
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

/** A worker stopped before its code had loaded */
export class WorkerLoadError extends Error {}

interface Slot {
    worker: WorkerLike;
    /** Its code has loaded */
    loaded: boolean;
    /** `prepare` calls waiting for that */
    onLoaded: { resolve: () => void; reject: (error: Error) => void }[];
    job: Job | null;
    idleTimer: ReturnType<typeof setTimeout> | null;
}

// eslint-disable-next-line max-lines-per-function -- one pool, one closure over its workers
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

    const rest = (slot: Slot) => {
        slot.idleTimer = setTimeout(() => stop(slot), idleMs);
    };

    const finished = (slot: Slot) => {
        slot.job = null;
        const next = waiting.shift();
        if (next) return run(slot, next);
        rest(slot);
    };

    const start = (): Slot => {
        const slot: Slot = {
            worker: makeWorker(),
            loaded: false,
            onLoaded: [],
            job: null,
            idleTimer: null,
        };
        slot.worker.addEventListener("message", (event) => {
            const job = slot.job;
            if ("ready" in event.data) {
                slot.loaded = true;
                for (const { resolve } of slot.onLoaded.splice(0)) resolve();
                if (!job) rest(slot);
                return;
            }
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
            const message =
                event instanceof ErrorEvent && event.message
                    ? event.message
                    : "The drill chart worker stopped";
            const error = slot.loaded
                ? new Error(message)
                : new WorkerLoadError(message);
            job?.reject(error);
            for (const { reject } of slot.onLoaded.splice(0)) reject(error);
            const next = waiting.shift();
            if (next) run(start(), next);
        });
        slots.push(slot);
        return slot;
    };

    return {
        /** Starts a worker if none is running, and resolves once its code has loaded. */
        prepare(): Promise<void> {
            return new Promise((resolve, reject) => {
                const slot = slots[0] ?? start();
                if (slot.loaded) resolve();
                else slot.onLoaded.push({ resolve, reject });
            });
        },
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
                for (const { reject } of slot.onLoaded.splice(0))
                    reject(new Error("Export stopped"));
                stop(slot);
            }
        },
        /** Workers running now (for tests). */
        get size() {
            return slots.length;
        },
    };
}
