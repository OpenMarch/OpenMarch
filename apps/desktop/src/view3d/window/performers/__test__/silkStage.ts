/**
 * One guard performer played by the window's own parts, for measuring and
 * drawing a flag's silk: the planner marches them along a path, the
 * Horn/Equipment channel plays real moves (or a pole path made up for the
 * case), `MarcherMotion` and `SilkMotion` drive `MarcherBodies` at any count,
 * and the silk is read back point by point as its shader draws it. No DOM
 * and no files: `silkStageAssets.ts` reads the assets for tests, and a page
 * can give its own.
 */
import * as THREE from "three";
import type { CueSegment } from "@openmarch/core";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import {
    defaultPerformerBody,
    sectionUniform,
    type HeightClass,
} from "@/view3d/core/marchers/looks";
import {
    buildCountClock,
    msAtCount,
    secondsPerCount,
    type CountClock,
} from "@/view3d/core/marchers/countClock";
import { planMarcher, plannedClips } from "@/view3d/core/marchers/planner";
import { planHornChannel } from "@/view3d/core/marchers/hornChannel";
import {
    familyHornEvents,
    type HeldHornEvent,
} from "@/view3d/core/marchers/equipmentSpans";
import type { HornEvent } from "@/view3d/core/marchers/hornChannel";
import {
    legRowsOf,
    planLowerBody,
    postureOfRow,
    type LegRow,
} from "@/view3d/core/marchers/lowerBody";
import { loweredEvents } from "@/view3d/core/guard/lowered";
import type { HoldRef } from "@/view3d/core/guard";
import { BODY_WORK_CLIP, SWAY_CLIP } from "@/view3d/core/guard/bodyWork";
import { cloneRig } from "@/view3d/render/instanced-marchers.js";
import { bodyWorkClip } from "../marchers/bodyWorkClip";
import { postureClip } from "../marchers/postureClip";
import { silkNetPoint } from "@/view3d/core/instruments/silkNet";
import type { ChannelPlay } from "@/view3d/render/channelState";
import type { HornRowSpec } from "@/view3d/render/channelBake";
import { prepBase } from "../marchers/platformClip";
import { plainRow } from "@/view3d/core/marchers/planner";
import {
    ClipSet,
    clipName,
    livePoolFor,
    type MarcherAssets,
} from "../marchers/useMarcherBodies";
import { liveRowClip } from "../marchers/bakeClips";
import { LIVE_ROWS, LiveChanges } from "../marchers/liveChange";
import { LiveSiteIndex, silkMemory } from "../marchers/liveSites";
import { hornRowSpec, hornRowsOf } from "../marchers/hornRows";
import {
    MarcherBodies,
    bakeForBodies,
    type MarcherQuality,
    type MarcherSlotLook,
} from "../marchers/marcherBodies";
import type { LoadedBody } from "../marchers/marcherAssets";
import {
    MarcherMotion,
    STEP_AHEAD,
    type HornSlot,
    type ShowPlans,
} from "../marchers/marcherMotion";
import { SilkMotion } from "../marchers/silkMotion";
import { silkFrameAt } from "../marchers/silkPole";
import { SILK_BONES, silkArmsOf } from "../marchers/silkNets";

export interface StageAssets {
    body: LoadedBody;
    clips: ReadonlyMap<string, THREE.AnimationClip>;
    manifest: Manifest;
    height: HeightClass;
}

/** 120 bpm all through. */
export const STEADY = buildCountClock(
    Array.from({ length: 64 }, (_, k) => ({
        timestamp: k * 0.5,
        duration: 0.5,
    })),
);

/** A move or a position: from a count to a count. */
export interface StageCue {
    from: number;
    to: number;
    /** A flag move's or position's name: "dropSpin", "flatRight". */
    value: string;
    settings?: Record<string, unknown>;
    /** "momentary" for a move, or a position that comes back; "lasting" for a position that stays: a change over `from` to `to`. */
    kind?: "momentary" | "lasting";
}

export interface StageOptions {
    assets: StageAssets;
    quality?: MarcherQuality;
    clock?: CountClock;
    /** The position they hold to start with: a flag position's name, "up" by default (carry). */
    start?: string;
    /**
     * The family the cues play in, "flag" by default. A swing flag's or a
     * pair's look (`flagLook`) with "flag" plays the 6 ft flag's rows on
     * the swing model, as forced measuring cases do.
     */
    family?: StageFamily;
    cues?: readonly StageCue[];
    /** The Horn/Equipment channel's events, in place of the cues'. */
    events?: readonly (HornEvent | HeldHornEvent)[];
    /** Their Lower body cues, compiled. */
    posture?: readonly CueSegment[];
    /** The pole's own path in place of any of that: the silk's frame (`silkPole.ts`) in the performer's space at count clock `c`, from count 0 to `counts`. */
    pole?: { counts: number; at: (c: number) => THREE.Matrix4 };
    /** Where they stand at each count boundary, m: side to side (+ is toward +X) and forward (+Z, the audience). */
    path?: (k: number) => readonly [number, number];
    /** Which way they face at each count boundary, radians. */
    heading?: (k: number) => number;
    look?: MarcherSlotLook;
    /** Glides their upper body over the march, as percussion does in a crab step. */
    steady?: boolean;
    /**
     * As the 3D View bakes and plays direction changes: an excerpt on the
     * CPU, and the changes built into the bake's pool when asked
     * ({@link SilkStage.build}), their swaps until then.
     */
    live?: boolean;
}

/** The guard family a stage plays its cues in: the 6 ft flag, or swing flags. */
export type StageFamily = "flag" | "swingFlag" | "doubleSwingFlag";
const prefixOf = (family: StageFamily) =>
    family === "flag" ? "flag" : "swing";
const ref = (name: string, family: StageFamily = "flag") =>
    (name === "up" || name === "carry"
        ? "up"
        : `${prefixOf(family)}.${name}`) as HoldRef;

export const flagLook = (
    guard?: "swingFlag" | "doubleSwingFlag",
): MarcherSlotLook => ({
    body: defaultPerformerBody(1),
    uniform: sectionUniform("Color Guard", "up", undefined, guard),
    silkColor: 0xcc2233,
});

/** The channel's events for `cues`, starting in `start`, played in `family`. */
export function stageEvents(
    cues: readonly StageCue[],
    start: string,
    clock: CountClock,
    family: StageFamily = "flag",
): HornEvent[] {
    const segments = cues.flatMap((c, i): CueSegment[] => {
        const base = {
            value: `builtin:${prefixOf(family)}.${c.value}`,
            label: "",
            settings: c.settings ?? {},
            cueId: i + 1,
        };
        return (c.kind ?? "momentary") === "momentary"
            ? [{ ...base, kind: "momentary", from: c.from, to: c.to }]
            : [
                  { ...base, kind: "transition", from: c.from, to: c.to },
                  {
                      ...base,
                      kind: "lasting",
                      from: c.to,
                      // until the next cue that lasts
                      to:
                          cues.slice(i + 1).find((n) => n.kind === "lasting")
                              ?.from ?? clock.counts,
                  },
              ];
    });
    return familyHornEvents(
        planHornChannel(segments, {
            defaultState: ref(start, family),
            secondsPerCount: (k) => secondsPerCount(clock, k),
        }),
        family,
    );
}

/** The first silk's bind frame, undone: what takes its frame to its bone. */
function bindOf(
    types: Map<"neutral-average", LoadedBody>,
    clips: Record<string, THREE.AnimationClip>,
    horn: HornRowSpec[],
    worn: MarcherSlotLook,
    quality: MarcherQuality,
): THREE.Matrix4 {
    const bodies = new MarcherBodies(
        types,
        bakeForBodies(types, clips, "left", horn),
        [worn],
        quality,
    );
    const { values } = (
        bodies.silkSet as unknown as {
            silks: { values: Record<string, number[]> }[];
        }
    ).silks[0];
    const rows = [values.aFrame0, values.aFrame1, values.aFrame2].flat();
    bodies.dispose();
    return new THREE.Matrix4()
        .fromArray([...rows, 0, 0, 0, 1])
        .transpose()
        .invert();
}

const POLE_ROW = "test:pole";
/** Samples a count of a made-up pole path. */
const POLE_SAMPLES = 16;

/** What one silk looks like at a count. */
export interface StageSilk {
    /** The silk's point (u, v) in the performer's space (feet at y = 0), as drawn. */
    point(u: number, v: number): THREE.Vector3;
    /** The silk frame's matrix in the performer's space. */
    frame: THREE.Matrix4;
    /** Each arm's shoulder, elbow, wrist and hand there. */
    arms: THREE.Vector3[][];
    fly: number;
    header: number;
}

export class SilkStage {
    readonly bodies: MarcherBodies;
    readonly motion: MarcherMotion;
    readonly silkMotion: SilkMotion;
    readonly clock: CountClock;
    readonly events: readonly (HornEvent | HeldHornEvent)[];
    readonly xz = new Float32Array(2);
    readonly heading = new Float32Array(1);
    readonly placed = new Uint8Array([1]);
    private readonly positions: Float64Array;
    private readonly bone = new Float32Array(16);
    private readonly armsAt: ReturnType<typeof silkArmsOf>;
    private readonly polePlay: ((c: number) => ChannelPlay) | null = null;
    /** The direction changes, with {@link StageOptions.live}. */
    readonly index: LiveSiteIndex;
    private readonly pool: ReturnType<typeof livePoolFor> = null;
    private readonly poolAssets: MarcherAssets;
    count = 0;

    // eslint-disable-next-line max-lines-per-function -- puts the window's parts together in their order
    constructor(o: StageOptions) {
        const { assets, clock = STEADY, family = "flag" } = o;
        this.clock = clock;
        const K = clock.counts;
        this.positions = new Float64Array((K + 1) * 2);
        const headings = new Float64Array(K + 1);
        for (let k = 0; k <= K; k++) {
            const [x, z] = o.path?.(k) ?? [0, 0];
            this.positions[k * 2] = x;
            this.positions[k * 2 + 1] = z;
            headings[k] = o.heading?.(k) ?? 0;
        }
        // (a built change adds its clip and manifest entry: this stage's own)
        const manifest = o.live
            ? {
                  clips: [
                      ...(assets.manifest as { clips: ManifestClip[] }).clips,
                  ],
              }
            : assets.manifest;
        const own = o.live
            ? new ClipSet([...assets.clips.values()], manifest)
            : assets.clips;
        const changes = o.live
            ? new LiveChanges(assets.body.scene, own as ClipSet, manifest)
            : null;
        if (changes) (own as ClipSet).resolve = changes.clipFor;
        const plan = planMarcher({
            manifest,
            heightClass: assets.height,
            heading: headings,
            positions: this.positions,
            bpm: clock.bpm,
            liveChange: changes?.request,
        });
        const standing =
            o.events ??
            stageEvents(o.cues ?? [], o.start ?? "up", clock, family);
        const attention = clipName("attention", assets.height);
        const rows = new Set([...plannedClips([plan]), attention]);
        const clips: Record<string, THREE.AnimationClip> = {};
        for (const n of rows) {
            const clip = own.get(prepBase(plainRow(n).row));
            if (!clip) throw new Error(`no clip ${n}`);
            clips[n] = clip;
        }
        const skeleton = assets.body.mesh.skeleton;
        const legs = planLowerBody(
            standing,
            family,
            (c) => msAtCount(clock, c) / 1000,
            o.posture
                ? { segments: o.posture, events: plan.events, lead: STEP_AHEAD }
                : null,
        );
        const events = loweredEvents(standing, family, legs?.postures ?? []);
        this.events = events;
        const legRows: Partial<Record<LegRow, string[]>> = {};
        for (const row of legs ? legRowsOf(legs) : []) {
            const name = clipName(row, assets.height);
            const rig = cloneRig(THREE, assets.body.scene);
            legRows[row] = [name];
            clips[name] =
                row === BODY_WORK_CLIP || row === SWAY_CLIP
                    ? bodyWorkClip(clips[attention], rig, name, row)
                    : postureClip(
                          clips[attention],
                          rig,
                          name,
                          postureOfRow(name)!.poseAt,
                      );
        }
        this.armsAt = silkArmsOf(skeleton, 1.758);
        const horn: HornRowSpec[] = hornRowsOf(events, family).map(
            (n) => hornRowSpec(n, skeleton)!,
        );
        const types = new Map([["neutral-average" as const, assets.body]]);
        const look = o.look ?? flagLook();
        const worn = {
            ...look,
            body: {
                ...look.body,
                bodyType: "neutral-average" as const,
                heightClass: assets.height,
            },
        };
        const quality = o.quality ?? "high";
        if (o.pole) {
            const { at, counts } = o.pole;
            // the bone that puts the silk's frame there
            const bind = bindOf(types, clips, horn, worn, quality);
            horn.push({
                ...horn[0],
                name: POLE_ROW,
                frames: counts * POLE_SAMPLES,
                at: undefined,
                propPath: (u) => at(u * counts).multiply(bind),
            });
        }
        const bake = bakeForBodies(
            types,
            clips,
            "left",
            horn,
            undefined,
            o.live
                ? {
                      cpuCopy: "excerpt",
                      keep: SILK_BONES,
                      pool: {
                          slotRows: LIVE_ROWS,
                          changes: plan.sites?.length ?? 0,
                          need: 0,
                          bytes: Infinity,
                      },
                  }
                : {},
        );
        this.index = new LiveSiteIndex([plan], silkMemory(clock, new Set([0])));
        this.poolAssets = {
            bodies: types,
            clips: own,
            manifest,
        } as unknown as MarcherAssets;
        this.pool = livePoolFor(this.poolAssets, bake, null);
        this.bodies = new MarcherBodies(types, bake, [worn], quality);
        if (o.pole) {
            const row = bake.rows[POLE_ROW];
            this.polePlay = () => ({
                row: row.row,
                frames: row.frames,
                counts: o.pole!.counts,
                phase: 0,
                rate: 1,
                once: true,
                propInBody: true,
            });
        }
        const slot: HornSlot = { family, events };
        this.motion = new MarcherMotion(
            [plan],
            manifest,
            this.bodies,
            this.polePlay ? [null] : [slot],
            [attention],
            [],
            [],
            [],
            [o.steady ?? false],
            {
                index: this.index,
                has: (row) => this.pool?.pool.has(row) ?? false,
                version: () => this.pool?.pool.version ?? 0,
            },
            { plans: [this.polePlay ? null : legs], rows: legRows },
        );
        const plans = {
            plans: [plan],
            planMs: 0,
            replanned: 1,
            inputs: { positions: [this.positions] },
        } as unknown as ShowPlans;
        const pole = this.polePlay;
        const past = {
            feetPlayAt: (s: number, c: number) => this.motion.feetPlayAt(s, c),
            heldPlayAt: (s: number, c: number) =>
                pole ? pole(c) : this.motion.heldPlayAt(s, c),
            inPlaneAt: (s: number, c: number) =>
                pole ? 0 : this.motion.inPlaneAt(s, c),
            bodyPoseAt: (s: number, c: number) => this.motion.bodyPoseAt(s, c),
            pastKey: (s: number) => this.motion.pastKey(s),
            switches: (s: number) => this.motion.switches(s),
        };
        this.silkMotion = new SilkMotion(
            plans,
            clock,
            this.bodies.silkSlots,
            past,
        );
    }

    /** Builds direction change `row` into the pool, as the scheduler does. */
    build(row: string): void {
        const { pool, rig } = this.pool!;
        const clip = liveRowClip(this.poolAssets, row, rig);
        if (!clip || !pool.put(row, clip)) throw new Error(`no ${row}`);
    }

    /** Lets change `row` go from the pool, unless a performer is still drawn from it. */
    drop(row: string): boolean {
        if (!this.motion.release(row, this.count + STEP_AHEAD)) return false;
        return this.pool!.pool.drop(row);
    }

    /** Seconds at count clock `c`. */
    seconds(c: number): number {
        return msAtCount(this.clock, c) / 1000;
    }

    /** Where the drill has them at plan count `c`, into `xz`. */
    private place(c: number): void {
        const K = this.clock.counts;
        const k = Math.min(Math.max(Math.floor(c), 0), K - 1);
        const t = Math.min(Math.max(c - k, 0), 1);
        const p = this.positions;
        for (let a = 0; a < 2; a++)
            this.xz[a] = p[k * 2 + a] + t * (p[k * 2 + 2 + a] - p[k * 2 + a]);
    }

    /** Poses the performer and their silks at count clock `c`, playing or standing closed for a paused show. */
    set(c: number, closed = false, paused = false): void {
        this.count = c;
        this.place(closed ? c : c + STEP_AHEAD);
        if (closed) this.motion.updateClosed(c, this.heading);
        else
            this.motion.update(
                c,
                this.xz,
                this.placed,
                this.heading,
                undefined,
                undefined,
                paused,
            );
        if (this.polePlay) this.bodies.setHorn(0, this.polePlay(c));
        this.bodies.writeFrame(
            this.xz,
            this.heading,
            this.placed,
            c,
            null,
            this.silkMotion.update(c),
        );
    }

    /** Silk `i` (instance order) as it is drawn now. */
    silk(i = 0): StageSilk {
        const set = this.bodies.silkSet!;
        const g = set.meshes[0].geometry.attributes;
        const a = (k: string, n: number) =>
            (g[k].array as Float32Array).subarray(i * n, i * n + n);
        const [fly, header, mirror, bone] = a("aSilk", 4);
        const at = a("aSilkAt", 1)[0];
        this.bodies.composer.boneInto(0, this.count, bone, this.bone);
        const m = new Float32Array(16);
        silkFrameAt(
            this.bone,
            {
                aFrame0: a("aFrame0", 4),
                aFrame1: a("aFrame1", 4),
                aFrame2: a("aFrame2", 4),
            },
            m,
        );
        const frame = new THREE.Matrix4().fromArray(m);
        const p = [0, 0, 0];
        const n = [0, 0, 0];
        const nets = set.nets!;
        const size = { fly, header, mirror };
        return {
            frame,
            arms: this.arms(),
            fly,
            header,
            point: (u, v) => {
                silkNetPoint(
                    u,
                    v,
                    size,
                    nets.data,
                    at * nets.floats,
                    nets.springs.net,
                    p,
                    n,
                );
                return new THREE.Vector3(...p).applyMatrix4(frame);
            },
        };
    }

    private arms(): THREE.Vector3[][] {
        const { bones, joints } = this.armsAt!;
        const m = new Float32Array(16);
        const at = new THREE.Matrix4();
        return [0, 1].map((arm) =>
            [0, 1, 2, 3].map((j) => {
                const bone = bones[arm * 2 + (j >> 1)];
                this.bodies.composer.boneInto(0, this.count, bone, m);
                return new THREE.Vector3()
                    .fromArray(joints, (arm * 4 + j) * 3)
                    .applyMatrix4(at.fromArray(m));
            }),
        );
    }

    dispose(): void {
        this.pool?.pool.dispose();
        this.bodies.dispose();
    }
}
