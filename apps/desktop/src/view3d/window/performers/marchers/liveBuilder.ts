/**
 * Direction changes built on the motion worker (`motion.worker.ts`), for the
 * `LiveScheduler` (`LiveSchedulerDeps.remote`). The scheduler still picks
 * what to build and when; this asks the worker for it and hands the rows over
 * when they're back, for the scheduler to copy into the pool: a fraction of a
 * millisecond, where building one here takes 25 ms.
 */
import type { MarcherAssets } from "./clipSet";
import type { RemoteBuild } from "./liveSites";
import type { MotionClient } from "./motionClient";
import type { RowReply } from "./motionProtocol";

/** Rows asked of the worker at once: enough to keep it busy, few enough that the nearest stay first. */
const IN_FLIGHT = 3;
/** Built rows kept until they're placed, at most (about 120 KB each). */
const KEEP_READY = 16;

type Rows = NonNullable<RowReply["rows"]>;

export class LiveBuilder {
    private readonly inFlight = new Set<string>();
    /** What came back: a change's rows, or null when it doesn't hold up. */
    private readonly back = new Map<string, Rows | null>();
    /** The worker refused: every change is built on this thread again. */
    private refused = false;
    /** Bumped by `clear`: answers to what was asked before it are dropped. */
    private round = 0;
    /** Changes the worker has built, for measures. */
    built = 0;

    constructor(
        private readonly motion: Pick<MotionClient, "row">,
        private readonly assets: MarcherAssets,
        private readonly slotRows: number,
        /** Something came back: the scheduler has work again. */
        private readonly onBack: () => void,
    ) {}

    readonly remote = (row: string): RemoteBuild => {
        const { spec } = this.assets;
        if (this.refused || !spec) return { state: "here" };
        const back = this.back.get(row);
        if (back !== undefined) {
            this.back.delete(row);
            return back ? { state: "ready", ...back } : { state: "failed" };
        }
        if (!this.inFlight.has(row) && this.inFlight.size < IN_FLIGHT)
            void this.ask({ spec, row, slotRows: this.slotRows });
        return { state: "pending" };
    };

    private async ask(req: Parameters<MotionClient["row"]>[0]): Promise<void> {
        const { row } = req;
        const round = this.round;
        this.inFlight.add(row);
        let reply: RowReply | null = null;
        let error: unknown;
        try {
            reply = await this.motion.row(req);
        } catch (e) {
            error = e;
        }
        if (round !== this.round) return;
        this.inFlight.delete(row);
        if (reply) {
            // before the row can play: the plans read its travel from its entry
            for (const e of reply.entries) this.assets.live.adopt(e);
            if (reply.rows) this.built++;
            this.back.set(row, reply.rows);
            for (const old of this.back.keys()) {
                if (this.back.size <= KEEP_READY) break;
                this.back.delete(old);
            }
        } else if (!this.refused) {
            this.refused = true;
            // eslint-disable-next-line no-console -- say why building came back to this thread
            console.warn(
                "3D View: the motion worker couldn't build a direction change; building on the render thread",
                error,
            );
        }
        this.onBack();
    }

    /** Drops what's asked for and what came back. */
    clear(): void {
        this.round++;
        this.inFlight.clear();
        this.back.clear();
    }
}
