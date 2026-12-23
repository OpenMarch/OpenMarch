/**
 * The window's side of the motion worker (`motion.worker.ts`). One client
 * serves one mounted 3D View: its worker starts with the first request (or
 * `start`) and ends with `close`.
 *
 * Every request may be refused: the worker didn't start, crashed, went
 * silent, or couldn't do it. Callers then do the work on their own thread,
 * as they do without a worker. A worker that failed as a whole isn't started
 * again.
 */
import type { BakedChannels } from "@/view3d/render/channelBake";
import type {
    BakeRequest,
    MotionReply,
    MotionRequest,
    MotionResponse,
    RowReply,
    RowRequest,
} from "./motionProtocol";

/** What the client needs from a worker. */
export interface MotionWorkerLike {
    postMessage(message: MotionRequest): void;
    onmessage: ((e: MessageEvent<MotionResponse>) => void) | null;
    onerror: ((e: ErrorEvent) => void) | null;
    onmessageerror: ((e: MessageEvent) => void) | null;
    terminate(): void;
}

/**
 * A worker that owes work and hasn't delivered any for this long (ms) is taken
 * for hung: several times what the largest bake takes on a slow Chromebook.
 *
 * Only a finished bake or change starts it over. Asking for more, cancelling,
 * and the worker's word that it dropped or couldn't do a request don't, so
 * editing on can't put off the end of a worker stuck on a download. A slow
 * worker is safe from edits that keep replacing its bakes: it finishes the one
 * it has started and delivers it though nobody waits for it any more, and
 * that counts.
 */
export const SILENT_MS = 60_000;

/** Who waits for a request's answer. */
interface Waiter {
    resolve: (reply: MotionReply) => void;
    reject: (error: Error) => void;
}

export class MotionClient {
    private worker: MotionWorkerLike | null = null;
    /** Why the worker is out of use for good, once it has failed. */
    private failure: Error | null = null;
    /** What the worker owes an answer to; null where nobody waits for it any more. */
    private readonly owed = new Map<number, Waiter | null>();
    private nextId = 1;
    private watch: ReturnType<typeof setTimeout> | undefined;

    constructor(private readonly createWorker: () => MotionWorkerLike) {}

    /** Starts the worker ahead of the first request, so its code is loaded by then. */
    start(): void {
        if (this.worker || this.failure) return;
        try {
            const worker = this.createWorker();
            worker.onmessage = (e) => this.receive(e.data);
            // a script that doesn't load says nothing about why
            worker.onerror = (e) =>
                this.fail(
                    new Error(
                        `3D View: motion worker: ${e.message || "didn't load"}`,
                    ),
                );
            worker.onmessageerror = () =>
                this.fail(
                    new Error("3D View: motion worker: unreadable reply"),
                );
            this.worker = worker;
        } catch (e) {
            this.fail(e instanceof Error ? e : new Error(String(e)));
        }
    }

    /** `req`'s texels; `cancel` when nobody waits for them any more. */
    bake(req: BakeRequest): {
        reply: Promise<BakedChannels>;
        cancel: () => void;
    } {
        const { id, reply } = this.send<BakedChannels>((id) => ({
            op: "bake",
            id,
            ...req,
        }));
        const cancel = () => {
            if (!this.owed.get(id)) return;
            // the worker still owes it: it says when it's done with it, or has dropped it
            this.owed.set(id, null);
            this.worker?.postMessage({ op: "cancel", id });
        };
        return { reply, cancel };
    }

    row(req: RowRequest): Promise<RowReply> {
        return this.send<RowReply>((id) => ({ op: "row", id, ...req })).reply;
    }

    /** Ends the worker; what's still asked for is refused. A later request starts a new one. */
    close(): void {
        this.end(new Error("3D View: closed"));
    }

    private send<T extends MotionReply>(
        request: (id: number) => MotionRequest,
    ): { id: number; reply: Promise<T> } {
        const id = this.nextId++;
        const reply = new Promise<MotionReply>((resolve, reject) => {
            this.start();
            if (!this.worker) {
                reject(this.failure!);
                return;
            }
            try {
                this.worker.postMessage(request(id));
                this.owed.set(id, { resolve, reject });
                if (this.owed.size === 1) this.listen();
            } catch (e) {
                reject(e instanceof Error ? e : new Error(String(e)));
            }
        });
        return { id, reply: reply as Promise<T> };
    }

    private receive(res: MotionResponse): void {
        const waiter = this.owed.get(res.id);
        this.owed.delete(res.id);
        if ("reply" in res || this.owed.size === 0) this.listen();
        if (!waiter || "cancelled" in res) return;
        if ("error" in res) waiter.reject(new Error(res.error));
        else waiter.resolve(res.reply);
    }

    /** Waits up to {@link SILENT_MS} from now for finished work, while the worker owes any. */
    private listen(): void {
        clearTimeout(this.watch);
        if (this.owed.size === 0) return;
        this.watch = setTimeout(
            () => this.fail(new Error("3D View: motion worker: no answer")),
            SILENT_MS,
        );
    }

    private fail(error: Error): void {
        this.failure ??= error;
        this.end(error);
    }

    private end(error: Error): void {
        clearTimeout(this.watch);
        this.worker?.terminate();
        this.worker = null;
        const waiters = [...this.owed.values()];
        this.owed.clear();
        for (const waiter of waiters) waiter?.reject(error);
    }
}
