/// <reference lib="webworker" />
/**
 * The 3D View's motion worker: samples the marchers' bake and builds the
 * direction changes near the playhead (`motionJobs.ts`), which on the render
 * thread stop the picture for as long as they take. It loads the clips and
 * one body itself, so none cross between the threads.
 */
import { loadMarcherAssets } from "./clipSet";
import { prefetchBaseMarcherAssets } from "./marcherAssets";
import { MotionJobs } from "./motionJobs";
import type {
    MotionReply,
    MotionRequest,
    MotionResponse,
} from "./motionProtocol";

// eslint-disable-next-line no-restricted-globals -- a worker's own scope
const scope = self as unknown as DedicatedWorkerGlobalScope;

const jobs = new MotionJobs((spec, key) =>
    loadMarcherAssets(spec, [spec.body], key),
);

// what every first bake needs, while the window still reads the show
prefetchBaseMarcherAssets();

type Job = Exclude<MotionRequest, { op: "cancel" }>;
/** Requests not started yet, in the order they came: the nearest change first. */
const waiting: Job[] = [];
let busy = false;

const buffersOf = (reply: MotionReply): Transferable[] =>
    ("layout" in reply
        ? [reply.data, reply.excerpt?.data]
        : [reply.rows?.rows]
    ).flatMap((a) => (a ? [a.buffer as ArrayBuffer] : []));

async function run(req: Job): Promise<void> {
    let res: MotionResponse;
    let transfer: Transferable[] = [];
    try {
        const reply =
            req.op === "bake" ? await jobs.bake(req) : await jobs.row(req);
        transfer = buffersOf(reply);
        res = { id: req.id, reply };
    } catch (error) {
        res = {
            id: req.id,
            error: error instanceof Error ? error.message : String(error),
        };
    }
    scope.postMessage(res, transfer);
}

/** Runs the requests one at a time, letting messages in between (a cancel for the next one). */
function next(): void {
    const req = waiting.shift();
    busy = req !== undefined;
    if (req) void run(req).then(() => setTimeout(next, 0));
}

scope.onmessage = ({ data: req }: MessageEvent<MotionRequest>) => {
    if (req.op === "cancel") {
        const i = waiting.findIndex((w) => w.id === req.id);
        if (i < 0) return;
        waiting.splice(i, 1);
        scope.postMessage({
            id: req.id,
            cancelled: true,
        } satisfies MotionResponse);
        return;
    }
    waiting.push(req);
    if (!busy) {
        busy = true;
        setTimeout(next, 0);
    }
};
