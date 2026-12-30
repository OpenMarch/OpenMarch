/**
 * A few performers played by the window's own parts, for measuring and
 * looking at their hair: the planner marches each along a path, the
 * Horn/Equipment channel plays real guard moves, and `MarcherMotion` and
 * `SilkMotion` drive `MarcherBodies` at any count. No DOM and no files:
 * `silkStageAssets.ts` reads the assets for tests, and the hair page
 * (`view3d-web/hair`) gives its own.
 */
import type * as THREE from "three";
import type { CueSegment } from "@openmarch/core";
import type { Manifest } from "@/view3d/render/step-blend.js";
import type { ChannelBakeOptions } from "@/view3d/render/channelBake";
import type { BodyType } from "@/view3d/core/marchers/looks";
import {
    buildCountClock,
    msAtCount,
    secondsPerCount,
    type CountClock,
} from "@/view3d/core/marchers/countClock";
import {
    planMarcher,
    plainRow,
    plannedClips,
} from "@/view3d/core/marchers/planner";
import { planHornChannel } from "@/view3d/core/marchers/hornChannel";
import { familyHornEvents } from "@/view3d/core/marchers/equipmentSpans";
import type { GuardFamilyId, HoldRef } from "@/view3d/core/guard";
import { prepBase } from "../marchers/platformClip";
import { clipName } from "../marchers/useMarcherBodies";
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

export interface HairStageAssets {
    bodies: ReadonlyMap<BodyType, LoadedBody>;
    /** Height class 1.00's clips by name. */
    clips: ReadonlyMap<string, THREE.AnimationClip>;
    manifest: Manifest;
}

export interface HairPerformer {
    look: MarcherSlotLook;
    /** Where they stand at each count boundary, m (+Z is toward the audience). */
    path?: (k: number) => readonly [number, number];
    heading?: (k: number) => number;
    piece?: GuardFamilyId;
    /** Guard moves: from a count to a count, by name ("rifle.toss"). */
    cues?: readonly {
        from: number;
        to: number;
        value: string;
        settings?: Record<string, unknown>;
    }[];
}

export class HairStage {
    readonly bodies: MarcherBodies;
    readonly motion: MarcherMotion;
    readonly silkMotion: SilkMotion;
    readonly clock: CountClock;
    readonly xz: Float32Array;
    readonly heading: Float32Array;
    readonly placed: Uint8Array;
    private readonly positions: Float64Array[];
    count = 0;

    constructor(
        assets: HairStageAssets,
        performers: readonly HairPerformer[],
        {
            counts = 32,
            bpm = 120,
            quality = "high",
            bake = {},
        }: {
            counts?: number;
            bpm?: number;
            quality?: MarcherQuality;
            bake?: ChannelBakeOptions;
        } = {},
    ) {
        const clock = buildCountClock(
            Array.from({ length: counts }, (_, k) => ({
                timestamp: (k * 60) / bpm,
                duration: 60 / bpm,
            })),
        );
        this.clock = clock;
        const n = performers.length;
        const K = clock.counts;
        this.xz = new Float32Array(n * 2);
        this.heading = new Float32Array(n);
        this.placed = new Uint8Array(n).fill(1);
        const attention = clipName("attention", 1);
        const rows = new Set([attention]);
        const hornRows = new Set<string>();
        const slots: HornSlot[] = [];
        this.positions = performers.map(
            (p) =>
                new Float64Array(
                    Array.from({ length: K + 1 }, (_, k) => [
                        ...(p.path?.(k) ?? [0, 0]),
                    ]).flat(),
                ),
        );
        const plans = performers.map((p, i) => {
            const plan = planMarcher({
                manifest: assets.manifest,
                heightClass: 1,
                heading: Float64Array.from({ length: K + 1 }, (_, k) =>
                    p.heading ? p.heading(k) : 0,
                ),
                positions: this.positions[i],
                bpm: clock.bpm,
            });
            for (const r of plannedClips([plan])) rows.add(r);
            const family = p.piece ?? "flag";
            const segments = (p.cues ?? []).map(
                (c, at): CueSegment => ({
                    value: `builtin:${c.value}`,
                    label: "",
                    settings: c.settings ?? {},
                    cueId: at + 1,
                    kind: "momentary",
                    from: c.from,
                    to: c.to,
                }),
            );
            const events = familyHornEvents(
                planHornChannel(segments, {
                    defaultState: "up" as HoldRef,
                    secondsPerCount: (k) => secondsPerCount(clock, k),
                }),
                family,
            );
            for (const r of hornRowsOf(events, family)) hornRows.add(r);
            slots.push({ family, events });
            return plan;
        });
        const clips: Record<string, THREE.AnimationClip> = {};
        for (const r of rows) {
            const clip = assets.clips.get(prepBase(plainRow(r).row));
            if (!clip) throw new Error(`no clip ${r}`);
            clips[r] = clip;
        }
        const skeleton = assets.bodies.values().next().value!.mesh.skeleton;
        const baked = bakeForBodies(
            assets.bodies,
            clips,
            "left",
            [...hornRows].map((r) => hornRowSpec(r, skeleton)!),
            undefined,
            bake,
        );
        this.bodies = new MarcherBodies(
            assets.bodies,
            baked,
            performers.map((p) => p.look),
            quality,
        );
        this.motion = new MarcherMotion(
            plans,
            assets.manifest,
            this.bodies,
            slots,
            performers.map(() => attention),
        );
        this.silkMotion = new SilkMotion(
            {
                plans,
                planMs: 0,
                replanned: n,
                inputs: { positions: this.positions },
            } as unknown as ShowPlans,
            clock,
            this.bodies.swingSlots,
            this.motion,
        );
    }

    seconds(c: number): number {
        return msAtCount(this.clock, c) / 1000;
    }

    /** Poses everyone at count clock `c`, playing or standing closed for a paused show, seen from `camera`. */
    set(
        c: number,
        closed = false,
        camera: [number, number, number] | null = null,
    ): void {
        this.count = c;
        const K = this.clock.counts;
        const at = closed ? c : c + STEP_AHEAD;
        const k = Math.min(Math.max(Math.floor(at), 0), K - 1);
        const t = Math.min(Math.max(at - k, 0), 1);
        this.positions.forEach((p, i) => {
            for (let a = 0; a < 2; a++)
                this.xz[i * 2 + a] =
                    p[k * 2 + a] + t * (p[k * 2 + 2 + a] - p[k * 2 + a]);
        });
        if (closed) this.motion.updateClosed(c, this.heading);
        else this.motion.update(c, this.xz, this.placed, this.heading);
        this.bodies.writeFrame(
            this.xz,
            this.heading,
            this.placed,
            c,
            camera,
            this.silkMotion.update(c, { closed }),
        );
    }

    dispose(): void {
        this.bodies.dispose();
    }
}
