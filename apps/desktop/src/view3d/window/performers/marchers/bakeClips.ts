/**
 * The clips a bake's rows are sampled from, and the bake itself on the
 * bodies' rig. Kept apart from `marcherBodies.ts` (meshes, materials) so the
 * motion worker (`motion.worker.ts`) bakes with this same code.
 */
import * as THREE from "three";
import { cloneRig } from "@/view3d/render/instanced-marchers.js";
import {
    bakeChannelData,
    bakeChannels,
    type BakedChannels,
    type BakeRowWriter,
    type ChannelBake,
    type ChannelBakeOptions,
    type HornRowSpec,
} from "@/view3d/render/channelBake";
import type { BodyType } from "@/view3d/core/marchers/looks";
import { PIT_PLAYING } from "@/view3d/core/instruments/holds";
import { plainRow } from "@/view3d/core/marchers/planner";
import { playingSource } from "@/view3d/core/pit/pitPlayers";
import { bodyWorkSource } from "@/view3d/core/guard/bodyWork";
import { holdClip, poseArms, type ArmPose } from "./armPose";
import { postureOfRow } from "@/view3d/core/marchers/lowerBody";
import { bodyWorkClip } from "./bodyWorkClip";
import { postureClip } from "./postureClip";
import type { MarcherAssets } from "./clipSet";
import { hornRowSpec } from "./hornRows";
import type { LoadedBody } from "./marcherAssets";
import { mirrorClip, mirrorName } from "./mirrorClip";
import {
    platformClip,
    platformRig,
    platformWeight,
    prepBase,
    type PlatformRig,
} from "./platformClip";

/** Which foot the band steps off on. "right" plays every clip mirrored. */
export type StepOffFoot = "left" | "right";

/** Whether row `name` bakes mirrored, and the row it mirrors. */
function mirrored(name: string, foot: StepOffFoot) {
    const { row, mirrored: rightFootRow } = plainRow(name);
    return { row, mirror: rightFootRow !== (foot === "right") };
}

/**
 * The clips to load for `names`: each mirrored row's partner too. A row
 * is mirrored when a right-foot move plays it (`mirrorRow`), or for every
 * row when the whole bake is on the right foot.
 */
export function clipsToLoad(
    names: readonly string[],
    foot: StepOffFoot,
): string[] {
    const out = new Set(names);
    for (const n of names) {
        const { row, mirror } = mirrored(n, foot);
        if (mirror) out.add(mirrorName(row));
    }
    return [...out];
}

/**
 * The clip a row bakes from: a mirrored row (a right-foot move's, or any
 * row on a right-foot bake) is the mirror of its partner (`mirrorName`), so
 * slides and built turns keep their travel direction while the feet swap;
 * then backward marching and closes go up on the platform of the foot
 * (`platformClip.ts`).
 */
export function clipForBake(
    name: string,
    clips: Record<string, THREE.AnimationClip>,
    foot: StepOffFoot,
    rig: PlatformRig,
): THREE.AnimationClip {
    const { row, mirror } = mirrored(name, foot);
    let clip = clips[name] ?? clips[row];
    if (mirror) {
        const partner = mirrorName(row);
        const source = clips[partner];
        if (!source)
            throw new Error(
                `3D View: clip ${partner} isn't loaded to mirror as ${name}`,
            );
        clip = mirrorClip(source, name);
    }
    const weight = platformWeight(name);
    return weight ? platformClip(clip, rig, weight) : clip;
}

/** `clips` as the Feet rows bake them (`clipForBake`); only the rows in `only`, when given. */
function feetClips(
    skeleton: THREE.Skeleton,
    clips: Record<string, THREE.AnimationClip>,
    foot: StepOffFoot,
    only?: ReadonlySet<string>,
): Record<string, THREE.AnimationClip> {
    const rig = platformRig(skeleton);
    const feet: Record<string, THREE.AnimationClip> = {};
    for (const name of Object.keys(clips)) {
        if (only && !only.has(name)) continue;
        feet[name] = clipForBake(name, clips, foot, rig);
    }
    return feet;
}

/**
 * Every v4u body shares one skeleton, so any of them bakes for all. The
 * Feet rows are the clips, each from `clipForBake`; the Horn/Equipment rows
 * are `horn` (holds and transitions, `hornRows.ts`). Rows add up across the
 * channels: a clip bakes once whatever the marchers carry.
 */
export function bakeForBodies(
    bodies: ReadonlyMap<BodyType, LoadedBody>,
    clips: Record<string, THREE.AnimationClip>,
    foot: StepOffFoot = "left",
    horn: readonly HornRowSpec[] = [],
    /** When given, only these Feet rows are baked: the ones marchers play. */
    only?: ReadonlySet<string>,
    /** The device's limits and what the CPU keeps (`bakeChannels`). */
    opts: ChannelBakeOptions = {},
): ChannelBake {
    const first = bodies.values().next().value;
    if (!first) throw new Error("3D View: no bodies to bake on");
    const feet = feetClips(first.mesh.skeleton, clips, foot, only);
    return bakeChannels(first.scene, { feet, horn }, opts);
}

/** What to bake, as plain data: the rows by name, and how. */
export interface BakeJob {
    /** The clips to take, comma-joined. */
    namesKey: string;
    /** The Feet rows to bake, `|`-joined; one per clip when null. */
    rowsKey: string | null;
    /** The Horn/Equipment rows, `|`-joined (`hornRows.ts`). */
    hornKey: string;
    foot: StepOffFoot;
    options: ChannelBakeOptions;
}

/** `job`'s texels, sampled on this thread from `assets`' clips. */
export function bakeJobData(
    assets: Pick<MarcherAssets, "bodies" | "clips">,
    job: BakeJob,
): BakedChannels {
    const first = assets.bodies.values().next().value;
    if (!first) throw new Error("3D View: no bodies to bake on");
    const { skeleton } = first.mesh;
    const clips: Record<string, THREE.AnimationClip> = {};
    let playingPose: ArmPose | null = null;
    for (const n of job.namesKey.split(",")) {
        // a pit player's row is attention's legs with the playing arms
        const legs = playingSource(n);
        if (legs !== null) {
            const clip = assets.clips.get(legs);
            if (!clip) throw new Error(`3D View: clip ${legs} isn't loaded`);
            playingPose ??= poseArms(skeleton, PIT_PLAYING);
            clips[n] = holdClip(clip, playingPose, n);
            continue;
        }
        // a guard's body work and the postures are attention's legs, bent
        const work = bodyWorkSource(n);
        const posture = postureOfRow(n);
        if (work || posture) {
            const standing = work?.standing ?? `attention${posture!.suffix}`;
            const clip = assets.clips.get(standing);
            if (!clip)
                throw new Error(`3D View: clip ${standing} isn't loaded`);
            const rig = cloneRig(THREE, first.scene);
            clips[n] = work
                ? bodyWorkClip(clip, rig, n, work.kind)
                : postureClip(clip, rig, n, posture!.poseAt);
            continue;
        }
        // a prep or right-foot row bakes from its base clip
        // (`clipForBake` lifts or mirrors it)
        const clip = assets.clips.get(prepBase(plainRow(n).row));
        if (!clip) throw new Error(`3D View: clip ${n} isn't loaded`);
        clips[n] = clip;
    }
    const horn = (job.hornKey ? job.hornKey.split("|") : [])
        .map((name) => hornRowSpec(name, skeleton))
        .filter((r) => r !== null);
    const only =
        job.rowsKey === null ? undefined : new Set(job.rowsKey.split("|"));
    const feet = feetClips(skeleton, clips, job.foot, only);
    return bakeChannelData(first.scene, { feet, horn }, job.options);
}

/** What a pool row is made with: the bodies' rig, as `bakeForBodies` bakes on it. */
export interface PoolRig {
    writer: BakeRowWriter;
    platform: PlatformRig;
}

/**
 * The clip a built change's row bakes from, as a full bake takes it
 * (`bakeJobData`, `clipForBake`): the change built if its clip isn't kept
 * (about 25 ms), and off the right foot its mirrored partner too. Null when
 * either doesn't hold up.
 */
export function liveRowClip(
    assets: Pick<MarcherAssets, "clips">,
    row: string,
    rig: Pick<PoolRig, "platform">,
): THREE.AnimationClip | null {
    const clips: Record<string, THREE.AnimationClip> = {};
    // the change itself, whose manifest entry carries its travel
    const [own, partner] = liveRowSources(row);
    const clip = assets.clips.get(own);
    if (!clip) return null;
    clips[row] = clip;
    if (partner !== undefined) {
        const mirroredClip = assets.clips.get(partner);
        if (!mirroredClip) return null;
        clips[mirrorName(plainRow(row).row)] = mirroredClip;
    }
    return clipForBake(row, clips, "left", rig.platform);
}

/** The built changes `row` is made from: its own, and off the right foot its mirrored partner. */
export function liveRowSources(row: string): [string, string?] {
    const { row: plain, mirrored: rightFoot } = plainRow(row);
    const own = prepBase(plain);
    return rightFoot ? [own, prepBase(mirrorName(plain))] : [own];
}
