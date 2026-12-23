/**
 * What the 3D View window and its motion worker (`motion.worker.ts`) say to
 * each other: plain data and typed arrays. A bake's texels and a built
 * change's rows are transferred, not copied.
 */
import type { BakedChannels } from "@/view3d/render/channelBake";
import type { ManifestClip } from "@/view3d/render/step-blend.js";
import type { BakeJob } from "./bakeClips";
import type { AssetSpec } from "./clipSet";

/** Bakes `job` from the assets `spec` names. */
export interface BakeRequest {
    spec: AssetSpec;
    job: BakeJob;
}

/** Builds the direction change that pool row `row` plays. */
export interface RowRequest {
    spec: AssetSpec;
    row: string;
    /** Rows a pool slot holds (`LivePool.slotRows`). */
    slotRows: number;
}

export interface RowReply {
    /**
     * The slot's staging image (`LivePool.putRows`) and the samples in it;
     * null when the change doesn't hold up, so its performers keep the swap.
     */
    rows: { frames: number; rows: Float32Array } | null;
    /** The manifest entries of the changes built for it: their root travel, which plans read. */
    entries: ManifestClip[];
}

export type MotionRequest =
    | ({ op: "bake"; id: number } & BakeRequest)
    | ({ op: "row"; id: number } & RowRequest)
    /** Nobody waits for request `id` any more: skip it if it hasn't started, and say so. */
    | { op: "cancel"; id: number };

export type MotionReply = BakedChannels | RowReply;

/**
 * Every request gets exactly one, a cancelled one too: the client keeps count of what's owed by it. A
 * bake cancelled once it has started is still finished and delivered: that is
 * how the client tells a slow worker from a hung one (`SILENT_MS`).
 */
export type MotionResponse =
    | { id: number; reply: MotionReply }
    | { id: number; error: string }
    | { id: number; cancelled: true };
