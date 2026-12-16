/**
 * Agent calls from every client run one at a time, in order (ADR 0022 §4.2). The queue has a limit:
 * a call over it, or one that can't start within 30 s, is refused with `busy`. A call whose client
 * hangs up while it waits is dropped.
 */

/** Why a queued call didn't run */
export class QueueRefusal extends Error {
    constructor(readonly code: "busy" | "cancelled") {
        super(code);
        this.name = "QueueRefusal";
    }
}

export interface CallQueueOptions {
    /** Calls that may wait while one runs (Implementation notes > Calls) */
    readonly maxWaiting?: number;
    /** How long a call may wait to start, in ms */
    readonly startTimeoutMs?: number;
}

interface Waiting {
    readonly start: () => void;
    readonly refuse: (refusal: QueueRefusal) => void;
}

export class CallQueue {
    private readonly maxWaiting: number;
    private readonly startTimeoutMs: number;
    private running = false;
    private readonly waiting: Waiting[] = [];

    constructor({
        maxWaiting = 20,
        startTimeoutMs = 30_000,
    }: CallQueueOptions = {}) {
        this.maxWaiting = maxWaiting;
        this.startTimeoutMs = startTimeoutMs;
    }

    /** Calls waiting to start, not counting the one running */
    get waitingCount(): number {
        return this.waiting.length;
    }

    /**
     * Runs `task` once every call before it has finished. Throws `QueueRefusal("busy")` when the
     * queue is full or the call can't start in time, and `QueueRefusal("cancelled")` when `signal`
     * aborts before it starts. Once started, the task runs to its end: it handles `signal` itself.
     */
    async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
        if (signal?.aborted) throw new QueueRefusal("cancelled");
        if (this.running) await this.waitForTurn(signal);
        else this.running = true;
        try {
            return await task();
        } finally {
            this.next();
        }
    }

    private waitForTurn(signal?: AbortSignal): Promise<void> {
        if (this.waiting.length >= this.maxWaiting)
            return Promise.reject(new QueueRefusal("busy"));
        return new Promise<void>((resolve, reject) => {
            let timer: ReturnType<typeof setTimeout> | undefined;
            const leave = () => {
                const index = this.waiting.indexOf(entry);
                if (index >= 0) this.waiting.splice(index, 1);
                if (timer !== undefined) clearTimeout(timer);
                signal?.removeEventListener("abort", onAbort);
            };
            const entry: Waiting = {
                start: () => {
                    leave();
                    resolve();
                },
                refuse: (refusal) => {
                    leave();
                    reject(refusal);
                },
            };
            const onAbort = () => entry.refuse(new QueueRefusal("cancelled"));
            timer = setTimeout(
                () => entry.refuse(new QueueRefusal("busy")),
                this.startTimeoutMs,
            );
            signal?.addEventListener("abort", onAbort, { once: true });
            this.waiting.push(entry);
        });
    }

    private next(): void {
        const following = this.waiting[0];
        // The slot passes straight to the next call, so nothing can start between them
        if (following) following.start();
        else this.running = false;
    }
}
