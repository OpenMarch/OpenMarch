/**
 * What the motion worker does (`motion.worker.ts`), apart from its messages:
 * bakes and direction changes, each made with the functions the render
 * thread uses (`bakeJobData`, `liveRowClip`, `stageClipRows`) on the same
 * assets, so the numbers are the same.
 */
import { BakeRowWriter, type BakedChannels } from "@/view3d/render/channelBake";
import { stageClipRows } from "@/view3d/render/livePool";
import {
    bakeJobData,
    liveRowClip,
    liveRowSources,
    type PoolRig,
} from "./bakeClips";
import type { AssetSpec, MarcherAssets } from "./clipSet";
import type { BakeRequest, RowReply, RowRequest } from "./motionProtocol";
import { platformRig } from "./platformClip";

/** Asset sets kept: the one drawn from, and the one the next bake is made from. */
const KEEP_SETS = 2;

interface Loaded {
    assets: MarcherAssets;
    rig: PoolRig;
}

export class MotionJobs {
    /** By `specKey`, the last used at the end. */
    private readonly sets = new Map<string, Promise<Loaded>>();

    constructor(
        private readonly load: (
            spec: AssetSpec,
            key: string,
        ) => Promise<MarcherAssets>,
    ) {}

    private assetsOf(spec: AssetSpec): Promise<Loaded> {
        const { body, classes, crab, turns, full } = spec;
        const key = JSON.stringify([body, classes, crab, turns, full]);
        const set =
            this.sets.get(key) ??
            this.load(spec, key).then((assets) => {
                const first = assets.bodies.values().next().value!;
                return {
                    assets,
                    rig: {
                        writer: new BakeRowWriter(first.scene),
                        platform: platformRig(first.mesh.skeleton),
                    },
                };
            });
        this.sets.delete(key);
        this.sets.set(key, set);
        for (const old of this.sets.keys()) {
            if (this.sets.size <= KEEP_SETS) break;
            this.sets.delete(old);
        }
        // a failed load lets the next ask try again
        set.catch(() => {
            if (this.sets.get(key) === set) this.sets.delete(key);
        });
        return set;
    }

    async bake({ spec, job }: BakeRequest): Promise<BakedChannels> {
        const { assets } = await this.assetsOf(spec);
        return bakeJobData(assets, job);
    }

    async row({ spec, row, slotRows }: RowRequest): Promise<RowReply> {
        const { assets, rig } = await this.assetsOf(spec);
        let rows: RowReply["rows"] = null;
        try {
            const clip = liveRowClip(assets, row, rig);
            if (clip) rows = stageClipRows(rig.writer, clip, slotRows);
        } catch (e) {
            // as on the render thread (`LiveScheduler`): this change swaps, the rest go on
            // eslint-disable-next-line no-console -- say why it swaps
            console.warn(`3D View: direction change ${row} failed`, e);
        }
        const entries = liveRowSources(row).flatMap(
            (name) => (name && assets.live.entry(name)) || [],
        );
        return { rows, entries };
    }
}
