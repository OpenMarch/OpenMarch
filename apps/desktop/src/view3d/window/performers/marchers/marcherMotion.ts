/**
 * Drives the 3D View's marchers from the drill (ADR 0010 D-7) and the
 * compiled cues (performer-behavior.md sections 8.2 and 8.3): plans every
 * marcher's clips for the whole show once, then each frame switches clips
 * where a marcher's event changes, places its body and turns it to its
 * heading, and switches its Horn/Equipment channel where its horn event
 * changes. A crossfade rewrites its blend weight and leg turn every frame;
 * everything else is written once.
 *
 * A direction change no shipped clip covers is planned once, with the swap
 * standing in for it (`MarcherPlan.sites`); each frame plays the change
 * where it's built into the bake's pool and the swap where it isn't
 * (`liveSites.ts`, fork #1682). While playing, a performer switches only
 * outside the change and the counts either side of it, never partway
 * through; paused, or after a jump, at once.
 */
import {
    compileCues,
    type CompileInput,
    type CompiledCues,
    type CueInput,
    type FieldProperties,
    type PerformerCarry,
    pixelsToWorld,
} from "@openmarch/core";
import type { Manifest } from "@/view3d/render/step-blend.js";
import type { ShowPositions } from "@/view3d/positions";
import {
    msAtCount,
    secondsPerCount as countSeconds,
    type CountClock,
} from "@/view3d/core/marchers/countClock";
import {
    planMarcher,
    REST_EPS,
    headingAt,
} from "@/view3d/core/marchers/planner";
import type { MarcherPlan, PlanInput } from "@/view3d/core/marchers/planner";
import {
    bodyAt,
    eventIndexAt,
    resolveSites,
} from "@/view3d/core/marchers/planner";
import type { HeightClass } from "@/view3d/core/marchers/looks";
import {
    marcherCueInputs,
    samePlannerCues,
    type MarcherCueInputs,
} from "@/view3d/core/marchers/cueInputs";
import { eyesFrontYaw } from "@/view3d/core/marchers/facing";
import type {
    DirectionChange,
    DotMode,
    Foot,
} from "@/view3d/core/marchers/planner";
import type { MarcherBodies } from "./marcherBodies";
import type { HoldFamily } from "@/view3d/core/instruments/holds";
import {
    hornEventAt,
    type HornEvent,
} from "@/view3d/core/marchers/hornChannel";
import type { HeldHornEvent } from "@/view3d/core/marchers/equipmentSpans";
import {
    bodyOfLegs,
    legPoseAt,
    type LegRow,
    type LowerBodyPlan,
} from "@/view3d/core/marchers/lowerBody";
import type { BodyPose } from "@/view3d/core/marchers/postures";
import { hornPlay, silkInPlaneAt, workBehind } from "./hornRows";
import type { ChannelPlay, FeetPlay } from "@/view3d/render/channelState";
import type { ChannelRow } from "@/view3d/render/bakeLayout";
import { bodyWorkPlay } from "./bodyWorkClip";
import { feetPlayOf, upperBodySway } from "./upperBodySway";
import type { LiveSiteIndex, SiteRef } from "./liveSites";

/**
 * One slot's Horn/Equipment channel over the show. An event that names its
 * own family and piece (`HeldHornEvent`, from Equipment cues) plays in that
 * family and draws that piece; the others play in `family`. No family
 * leaves the arms on the Feet.
 */
export interface HornSlot {
    family: HoldFamily | null;
    events: readonly (HornEvent | HeldHornEvent)[];
}

/** What the slots' legs do apart from their steps (`core/marchers/lowerBody.ts`), and the Feet rows they do it in. */
export interface MotionLegs {
    /** Per slot; null leaves it standing between its steps. */
    plans: readonly (LowerBodyPlan | null)[];
    /** Per leg row some slot plays (`legRowsOf`): its name per slot, for its height class. */
    rows: Readonly<Partial<Record<LegRow, readonly string[]>>>;
}

export interface ShowPlans {
    /** Per slot; null when the marcher has no positions. */
    plans: (MarcherPlan | null)[];
    /** How long planning took, in ms. */
    planMs: number;
    /** How many marchers were planned again (the rest were reused). */
    replanned: number;
    /** True when any marcher in the show needs a clip from the lazy `turns/` pack. */
    needsTurns: boolean;
    /** What each plan was made from, so the next call can reuse it. */
    inputs: {
        positions: (Float64Array | null)[];
        positionsSource: ShowPositions | null;
        clock: CountClock;
        fieldProperties: FieldProperties;
        manifest: Manifest;
        heightClasses: readonly HeightClass[];
        bpm: Float64Array;
        ids: readonly number[];
        cues: WindowCues | null;
        dotMode: DotMode | readonly DotMode[] | null;
        crabs: readonly boolean[] | null;
        directionChange: DirectionChange | readonly DirectionChange[] | null;
        deferTurns: boolean;
    };
}

/**
 * Whether these plans name every direction change they'll play: made, with
 * the lazy turns pack they need loaded. Their changes are built as the
 * playhead nears them (`liveSites.ts`), an export's frame by frame
 * (`prepareLiveChanges`), so a video export waits only for this (fork #1666,
 * #1682).
 */
export function changesSettled(
    plans: Pick<ShowPlans, "needsTurns"> | null,
    hasTurns: boolean,
): boolean {
    if (!plans) return false;
    return !plans.needsTurns || hasTurns;
}

/** What the window's compile reads besides the marchers and beats. */
export interface WindowCueInputs {
    /** The show's stored cues (`useStoredCues`); none when left out. */
    cues?: readonly CueInput[];
    /** Each section's usual equipment, for the Equipment default (`performers/cueSections`). */
    sections?: CompileInput["sections"];
    /**
     * 1 for each count on which any performer travels (`bandMovingCounts`),
     * for the hold style when the show is set to mark time: marchers then
     * mark time while the band moves.
     */
    bandMoving?: ArrayLike<number> | null;
    /** The hold style on those counts (Show settings); stand when omitted. */
    holdWhileBandMoves?: NonNullable<
        CompileInput["showDefaults"]
    >["holdWhileBandMoves"];
    /**
     * The styles the marchers' Held holds carry, by count (`holdStyleSpans`):
     * each wins over the show setting for the counts it covers (ADR 0015 D-5).
     */
    holdStyles?: CompileInput["holdStyles"];
    /**
     * What each marcher carries, which decides the Position default.
     * Marchers carry nothing when it is left out.
     */
    carries?: (marcherId: number) => PerformerCarry;
    /** Values the show adds to the cue library: its flags (fork #985) */
    values?: CompileInput["values"];
}

/** The window's compiled cues, with the show setting the planner reads beside them. */
export interface WindowCues {
    compiled: CompiledCues;
    /** The show's step-off foot: a show setting, not a cue (ADR 0015 D-1). */
    stepOffFoot: Foot;
}

/**
 * Compiles the 3D View's performer behavior from the marchers, the timed
 * beats (in the count clock's order) and the show's stored cues (ADR 0015):
 * each cue type's parameter per performer, and the hold style. `stepOffFoot`
 * is the show's saved default.
 */
export function compileWindowCues(
    marchers: readonly { id: number; section: string }[],
    beats: readonly { id: number; timestamp: number; duration: number }[],
    stepOffFoot: Foot,
    inputs: WindowCueInputs = {},
): WindowCues {
    const { bandMoving, carries = () => "none" } = inputs;
    const compiled = compileCues({
        beats: beats
            .filter((b) => b.duration > 0)
            .sort((a, b) => a.timestamp - b.timestamp)
            .map((b) => ({ id: b.id, duration: b.duration })),
        marchers: marchers.map((m) => ({
            id: m.id,
            section: m.section,
            carries: carries(m.id),
        })),
        cues: inputs.cues ?? [],
        sections: inputs.sections,
        values: inputs.values,
        bandTravels: bandMoving ? (c) => bandMoving[c] === 1 : undefined,
        holdStyles: inputs.holdStyles,
        // uniformColor (the Silk default's color) is left for later: no view draws it yet
        showDefaults: {
            holdWhileBandMoves: inputs.holdWhileBandMoves,
        },
    });
    return { compiled, stepOffFoot };
}

const sameArray = (
    a: ArrayLike<number> | null,
    b: ArrayLike<number> | null,
) => {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
};

/**
 * Each marcher's drill position at every count boundary (x, z interleaved);
 * null for a marcher without positions. Boundary by boundary, so the resolver
 * is sampled once per boundary for every marcher.
 */
export function sampleDrill(
    ids: readonly number[],
    positions: ShowPositions | null,
    clock: CountClock,
    fieldProperties: FieldProperties,
): (Float64Array | null)[] {
    const K = clock.counts;
    const point = { x: 0, z: 0 };
    const sampled = ids.map((id) =>
        positions?.has(id) && K > 0 ? new Float64Array((K + 1) * 2) : null,
    );
    if (!positions) return sampled;
    for (let k = 0; k <= K; k++) {
        for (let i = 0; i < ids.length; i++) {
            const p = sampled[i];
            if (!p) continue;
            if (
                !positions.positionInto(
                    ids[i],
                    clock.boundariesMs[k],
                    fieldProperties,
                    point,
                )
            ) {
                sampled[i] = null;
                continue;
            }
            p[k * 2] = point.x;
            p[k * 2 + 1] = point.z;
        }
    }
    return sampled;
}

/**
 * 1 for each count on which any marcher's dot travels (the planner's
 * `REST_EPS`), from pre-sampled drill boundaries (`sampleDrill`).
 */
export function bandMovingFromSamples(
    sampled: readonly (Float64Array | null)[],
    counts: number,
): Uint8Array {
    const K = counts;
    const moving = new Uint8Array(Math.max(K, 0));
    for (const p of sampled) {
        if (!p) continue;
        for (let k = 0; k < K; k++)
            if (
                !moving[k] &&
                Math.hypot(
                    p[k * 2 + 2] - p[k * 2],
                    p[k * 2 + 3] - p[k * 2 + 1],
                ) > REST_EPS
            )
                moving[k] = 1;
    }
    return moving;
}

/**
 * 1 for each count on which any marcher's dot travels (the planner's
 * `REST_EPS`), from drill samples at each count boundary.
 */
export function bandMovingCounts(
    ids: readonly number[],
    positions: ShowPositions | null,
    clock: CountClock,
    fieldProperties: FieldProperties,
): Uint8Array {
    return bandMovingFromSamples(
        sampleDrill(ids, positions, clock, fieldProperties),
        clock.counts,
    );
}

/**
 * What the cues ask of marcher `id`, whose drill samples are `sampled`. Out
 * here because a plan that faces its direction of travel keeps what this
 * makes: inside `planShow` it would keep the plans before it as well.
 */
function cueInputsOf(
    cues: WindowCues,
    id: number,
    sampled: Float64Array,
    positions: ShowPositions | null,
    clock: CountClock,
    fieldProperties: FieldProperties,
): MarcherCueInputs {
    const point = { x: 0, z: 0 };
    return marcherCueInputs(cues.compiled, id, sampled, {
        // a Facing point is in field coordinates, like the dots
        pointToWorld: (x, y) => {
            const w = pixelsToWorld(fieldProperties, { x, y });
            return [w.x, w.z];
        },
        pointAt: (count) => {
            const at = positions?.pathPointInto(
                id,
                msAtCount(clock, count),
                fieldProperties,
                point,
            );
            return at ? [point.x, point.z] : [0, 0];
        },
        secondsPerCount: (k) => countSeconds(clock, k),
        stepOffFoot: cues.stepOffFoot,
    });
}

/**
 * Samples every marcher's drill at each count boundary and plans its clips.
 * Each marcher is planned on its own; what a hold does comes from the hold
 * style (the hold's own style, else the show setting, `compileWindowCues`).
 */
export function planShow(
    ids: readonly number[],
    positions: ShowPositions | null,
    heightClasses: readonly HeightClass[],
    clock: CountClock,
    fieldProperties: FieldProperties,
    manifest: Manifest,
    /** The compiled cues; null plays the defaults (front facing, stand). */
    cues: WindowCues | null,
    previous: ShowPlans | null = null,
    /** What the dot marks, for the show or per count; null is foot on the dot. */
    dotMode: DotMode | readonly DotMode[] | null = null,
    /** Per marcher: travels in a crab step (`core/marchers/crab.ts`). */
    crabs: readonly boolean[] | null = null,
    /** How direction changes go, for the show or per count; null is the default. */
    directionChange: DirectionChange | readonly DirectionChange[] | null = null,
    /** Names the changes no shipped clip covers (`PlanInput.liveChange`). */
    liveChange: PlanInput["liveChange"] = undefined,
    /** Defer live changes for turns-pack pairs while the lazy `turns/` pack loads. */
    deferTurns = false,
    /** Optional pre-sampled drill boundaries (`sampleDrill`) to avoid sampling twice. */
    preSampled?: (Float64Array | null)[],
): ShowPlans {
    const t0 = performance.now();
    // A drill edit usually moves a few marchers; a live-change replan or cue
    // change keeps the exact same ShowPositions, clock and field, so skip
    // re-sampling the resolver altogether when those references match.
    const prev = previous?.inputs;
    const reuseSampled =
        !!prev &&
        prev.positionsSource === positions &&
        prev.clock === clock &&
        prev.fieldProperties === fieldProperties &&
        sameArray(prev.ids, ids);
    const sampled = reuseSampled
        ? prev.positions
        : (preSampled ?? sampleDrill(ids, positions, clock, fieldProperties));
    // Reuse every plan whose inputs are unchanged (same marcher, drill
    // samples, class, manifest and, of the cues, those the planner reads: a
    // Position or Equipment edit moves no feet).
    const reuseAll =
        !!prev &&
        prev.manifest === manifest &&
        prev.deferTurns === deferTurns &&
        prev.dotMode === dotMode &&
        prev.directionChange === directionChange &&
        sameArray(prev.bpm, clock.bpm) &&
        clock.counts + 1 === (prev.positions.find((p) => p)?.length ?? 0) / 2;
    /** Whether marcher `id`'s cues plan as they did in `prev` */
    const sameCues = (id: number) => {
        const before = prev?.cues ?? null;
        if (before === cues) return true;
        return (
            !!before &&
            !!cues &&
            before.stepOffFoot === cues.stepOffFoot &&
            samePlannerCues(before.compiled, cues.compiled, id)
        );
    };
    const prevIndex = new Map((prev?.ids ?? []).map((id, i) => [id, i]));
    // `positions` is one marcher's samples below
    const showPositions = positions;
    let replanned = 0;
    let needsTurns = false;
    const plans = sampled.map((positions, i) => {
        if (!positions) return null;
        const h = heightClasses[i] ?? 1;
        const j = prevIndex.get(ids[i]);
        const inputsFromCues = () =>
            cues &&
            cueInputsOf(
                cues,
                ids[i],
                positions,
                showPositions,
                clock,
                fieldProperties,
            );
        let fromCues: MarcherCueInputs | null | undefined;
        if (
            reuseAll &&
            j !== undefined &&
            prev!.heightClasses[j] === h &&
            (prev!.crabs?.[j] ?? false) === (crabs?.[i] ?? false) &&
            sameArray(prev!.positions[j], positions) &&
            previous!.plans[j] &&
            sameCues(ids[i])
        ) {
            const kept = previous!.plans[j]!;
            // Facing the direction of travel also follows the path between
            // the counts, which `positions` doesn't show
            const bent = !!kept.travel && !reuseSampled;
            if (bent) fromCues = inputsFromCues();
            if (!bent || sameArray(kept.headings, fromCues!.heading)) {
                if (bent) kept.travel = fromCues!.travel;
                if (kept.needsTurns) needsTurns = true;
                return kept;
            }
        }
        replanned++;
        fromCues ??= inputsFromCues();
        const plan = planMarcher({
            manifest,
            heightClass: h,
            heading: fromCues?.heading ?? 0,
            turnSpan: fromCues?.turnSpan,
            travel: fromCues?.travel,
            feet: fromCues?.feet,
            dotMode: dotMode ?? undefined,
            directionChange: directionChange ?? undefined,
            crab: crabs?.[i] ?? false,
            positions,
            bpm: clock.bpm,
            liveChange,
            deferTurns,
        });
        if (plan.needsTurns) needsTurns = true;
        return plan;
    });
    return {
        plans,
        needsTurns,
        planMs: performance.now() - t0,
        replanned,
        inputs: {
            positions: sampled,
            positionsSource: positions,
            clock,
            fieldProperties,
            manifest,
            heightClasses,
            bpm: clock.bpm,
            ids,
            cues,
            dotMode,
            crabs,
            directionChange,
            deferTurns,
        },
    };
}

/**
 * How far the marchers run ahead of the show's count clock, in counts
 * (docs/3d/technique.md, "Steps and timing"). The planner lands each step at
 * the end of the drill count it covers, but the editor's "Count C" click is
 * that count's start: playing the plan one count ahead lands each heel on
 * its click. The step-off plays during the count before a move, the left
 * foot lands on count 1, the right on count 8, and the close finishes on
 * the hold's count 1, as the 2D dot arrives. During a move the body runs
 * half a step ahead of the 2D dot. `CUE_LEAD` in `cueInputs.ts` must match.
 */
export const STEP_AHEAD = 1;

/**
 * While they face their direction of travel, performers read their paths a
 * count ahead, a share of them each frame: not all in the frame a count starts.
 */
const TRAVEL_READ_FRAMES = 8;

/** A slot's cursor while it stands in the closed position (`updateClosed`). */
const CLOSED = -2;
/** A slot's cursor while it plays a pit instrument (`update`'s `players`). */
const PLAYING = -3;
/** A slot's cursor while it stands on a podium in its podium stance (`update`'s `podium`). */
const ON_PODIUM = -4;
/** The same, standing at attention because the podium stance isn't baked yet. */
const ON_PODIUM_ATTENTION = -5;

/** Which of a performer's held looks an event plays on. */
const heldBy = (e: HornEvent | HeldHornEvent) => ("held" in e ? e.held : 0);

/** Where a show's built direction changes are (`MarcherMotion`'s `live`). */
export interface MotionLive {
    /** Every performer's changes (`LiveSiteIndex`). */
    index: LiveSiteIndex;
    /** Whether row `row` is in the bake's pool, ready to play. */
    has: (row: string) => boolean;
    /** Bumped whenever the pool's rows change (`LivePool.version`). */
    version: () => number;
    /** Whether row `row` can't be built (its performers keep the swap), for {@link MotionStats}. */
    failed?: (row: string) => boolean;
}

/** How the changes played went, counted as performers start them while playing on. */
export interface MotionStats {
    /** Started as built. */
    built: number;
    /** Started as the swap though they could be built (not built in time, or no room). */
    snapped: number;
    /** Started as the swap because they can't be built. */
    failed: number;
}

/** Per-frame state: which event each marcher plays. */
export class MarcherMotion {
    private readonly cursor: Int32Array;
    /** Per slot: 1 while it holds the playing pose, as last told to the bodies (`markPlaying`). */
    private readonly playingNow: Uint8Array;
    /** Per slot: 1 while its Feet play body work rather than its event's own clip. */
    private readonly giving: Uint8Array;
    private readonly hornCursor: Int32Array;
    /** Per slot: how far behind its move the row it plays is (`workBehind`). */
    private readonly hornBehind: Float64Array;
    /** Per slot, 1 while its hands play a posture's event as standing (`hornPlayOf`). */
    private readonly hornStood: Uint8Array;
    private readonly out = { x: 0, z: 0 };
    private readonly shift: [number, number, number] = [0, 0, 0];
    /** Each slot's plan with its built changes put in (`resolveSites`). */
    private readonly plans: (MarcherPlan | null)[];
    /** Per slot, per site: 1 where the built change plays. */
    private readonly chosen: (Uint8Array | null)[];
    /** The plan count the last `update` played. */
    private lastPlanC = Number.NaN;
    /** Frames drawn, to share out the reading of paths (`TRAVEL_READ_FRAMES`). */
    private frames = 0;
    /** The next `update` may switch anywhere (after `updateClosed`). */
    private freeNext = true;
    private seenVersion = -1;
    /** A change waits for its performers to leave it before switching. */
    private pending = false;
    /** Per slot: the plan counts from which its changes have switched to built or swap, in order ({@link switches}). */
    private readonly switched: number[][];
    readonly stats: MotionStats = { built: 0, snapped: 0, failed: 0 };

    constructor(
        private readonly base: readonly (MarcherPlan | null)[],
        private readonly manifest: Manifest,
        private readonly bodies: MarcherBodies,
        /** Per slot; null (or none given) leaves the slot's arms on the Feet. */
        private readonly horns: readonly (HornSlot | null)[] = [],
        /**
         * Per slot: the `attention` Feet row for its height class, which
         * `updateClosed` stands it in. None given leaves `updateClosed`
         * placing and turning the slots alone.
         */
        private readonly attention: readonly string[] = [],
        /**
         * Per slot: the Feet row a pit player holds (`PLAYING_CLIP` for its
         * height class). None given leaves players on their planned clips.
         */
        private readonly playing: readonly string[] = [],
        /**
         * Per slot: the Feet row it holds on a podium (`PODIUM_CLIP` for its
         * height class). None given leaves it at attention there.
         */
        private readonly podium: readonly string[] = [],
        /**
         * Per slot: looks at the front whichever way it faces (`isEyesFrontSection`), its
         * head turned from its chest by `eyesFrontYaw` of its heading (`writeHeads`). None
         * given, none do.
         */
        private readonly eyesFront: readonly boolean[] = [],
        /**
         * Per slot: glides its upper body over the march (percussion in a
         * crab step, `upperBodySway.ts`). None given, none do.
         */
        private readonly steady: readonly boolean[] = [],
        /** The show's direction changes and the pool they're built into; none plays every swap. */
        private readonly live: MotionLive | null = null,
        /** None given, everyone stands between their steps. */
        private readonly legs: MotionLegs | null = null,
    ) {
        this.plans = [...base];
        this.chosen = base.map((p) =>
            p?.sites?.length ? new Uint8Array(p.sites.length) : null,
        );
        this.switched = base.map(() => []);
        this.cursor = new Int32Array(base.length).fill(-1);
        this.playingNow = new Uint8Array(base.length);
        this.giving = new Uint8Array(base.length);
        this.hornCursor = new Int32Array(base.length).fill(-1);
        this.hornBehind = new Float64Array(base.length);
        this.hornStood = new Uint8Array(base.length);
    }

    /**
     * Lets the next `update` switch every change to built or swap at once,
     * wherever the performers are, as after a jump: a video export's first
     * frame, so it starts the same whatever the frames before it played.
     */
    unlock(): void {
        this.freeNext = true;
    }

    /** Slot `slot`'s plan as it plays now: its built changes in, the swap for the rest. */
    planOf(slot: number): MarcherPlan | null {
        return this.plans[slot];
    }

    /**
     * Whether site `r` is too near plan count `planC` to switch while
     * playing: its performer is in it or the count either side, or their
     * silk still swings from it (`SiteRef.until`).
     */
    private static locked(r: SiteRef, planC: number): boolean {
        return planC >= r.from - 1 && planC < Math.max(r.to + 1, r.until);
    }

    /**
     * The plan counts from which slot `slot`'s Feet have become others than
     * they were, one for each time a change of its switched to built or back
     * to its swap: what was read of its past from there on ({@link
     * feetPlayAt}) has to be read again.
     */
    switches(slot: number): readonly number[] {
        return this.switched[slot];
    }

    private resolve(slot: number): void {
        const plan = this.base[slot];
        const chosen = this.chosen[slot];
        if (!plan || !chosen) return;
        this.plans[slot] = resolveSites(
            plan,
            this.manifest,
            (_, i) => chosen[i] === 1,
        );
        // the events moved: find this slot's again and write its clip
        if (this.cursor[slot] >= 0) this.cursor[slot] = -1;
    }

    /**
     * Plays each change built where it may switch at plan count `planC`:
     * anywhere when `free`, else only where its performers aren't in it or
     * the counts either side.
     */
    private pickChanges(planC: number, free: boolean): void {
        const live = this.live;
        if (!live) return;
        const last = this.lastPlanC;
        // a jump, or going back: switch anywhere
        if (!(planC >= last && planC - last <= 1)) free = true;
        else {
            // the changes performers start now, for the stats
            live.index.touching(last, planC + 1e-9, (r) => {
                if (r.from <= last || r.from > planC) return;
                if (this.chosen[r.slot]?.[r.site]) this.stats.built++;
                else if (live.failed?.(r.row)) this.stats.failed++;
                else this.stats.snapped++;
            });
        }
        this.lastPlanC = planC;
        this.choose(live, planC, free);
    }

    /** Switches the changes the pool holds to built, and the rest to their swaps, as {@link pickChanges} says. */
    private choose(live: MotionLive, planC: number, free: boolean): void {
        const version = live.version();
        // nothing has changed since the last pass, and nothing waits to switch
        if (!this.pending && version === this.seenVersion) return;
        this.seenVersion = version;
        this.pending = false;
        let dirty: Set<number> | null = null;
        for (const r of live.index.refs) {
            const chosen = this.chosen[r.slot];
            if (!chosen) continue;
            const want = live.has(r.row) ? 1 : 0;
            if (chosen[r.site] === want) continue;
            if (!free && MarcherMotion.locked(r, planC)) {
                this.pending = true;
                continue;
            }
            chosen[r.site] = want;
            this.switched[r.slot].push(r.from);
            (dirty ??= new Set()).add(r.slot);
        }
        if (dirty) for (const slot of dirty) this.resolve(slot);
    }

    /**
     * Lets go of row `row` (a built change leaving the pool), the playhead at
     * plan count `planC`: its performers play the swap from the next
     * `update`. False while one of them plays the change or is about to, at
     * `planC` or where the last `update` left them, paused or not: a paused
     * show may play on from there, and the next frame mustn't switch the
     * change out partway.
     */
    release(row: string, planC: number = this.lastPlanC): boolean {
        const refs = this.live?.index.byRow.get(row);
        if (!refs) return true;
        for (const r of refs)
            if (
                this.chosen[r.slot]?.[r.site] &&
                (MarcherMotion.locked(r, this.lastPlanC) ||
                    MarcherMotion.locked(r, planC))
            )
                return false;
        const dirty = new Set<number>();
        for (const r of refs) {
            const chosen = this.chosen[r.slot];
            if (!chosen?.[r.site]) continue;
            chosen[r.site] = 0;
            this.switched[r.slot].push(r.from);
            dirty.add(r.slot);
        }
        for (const slot of dirty) this.resolve(slot);
        return true;
    }

    private apply(
        slot: number,
        plan: MarcherPlan,
        index: number,
        planCount: number,
    ): void {
        const play = feetPlayOf(
            plan.events[index],
            this.bodies.bake.rows,
            planCount,
            STEP_AHEAD,
        );
        if (!play) return; // not baked yet (the bake set is catching up)
        this.bodies.setClip(slot, play);
    }

    /**
     * What slot `slot`'s Feet play at plan count `planC`, in event `index`,
     * for legs doing something other than the plan's steps (`legPoseAt`):
     * null while they aren't, or their row isn't baked.
     */
    private legsAt(
        slot: number,
        plan: MarcherPlan,
        index: number,
        planC: number,
    ): (FeetPlay & { row: ChannelRow }) | null {
        const legs = this.legs?.plans[slot];
        if (!legs) return null;
        const pose = legPoseAt(legs, plan.events, index, planC, STEP_AHEAD);
        if (!pose) return null;
        const name = this.legs!.rows[pose.row]?.[slot];
        const row = name === undefined ? null : this.bodies.bake.rows[name];
        return row ? bodyWorkPlay(row, pose.at) : null;
    }

    /** Whether slot `slot` holds an instrument's or a podium's stance instead of its plan. */
    private stands(slot: number): boolean {
        const at = this.cursor[slot];
        return at === PLAYING || at === ON_PODIUM || at === ON_PODIUM_ATTENTION;
    }

    /** What slot `slot` plays of its event `e`: without what a posture asks of the hands where the legs aren't in it (`stands`). */
    private hornPlayOf(
        slot: number,
        e: HornEvent,
        family: HoldFamily,
        count: number,
    ): ChannelPlay | null {
        const { rows } = this.bodies.bake;
        if (e.body === undefined || !this.stands(slot))
            return hornPlay(e, family, rows, count);
        return hornPlay({ ...e, body: undefined }, family, rows, count);
    }

    /** Where the lower body of slot `slot` has the rest of it at show count `count` (`postures.ts`): null standing, or marching. */
    bodyPoseAt(slot: number, count: number): BodyPose | null {
        const legs = this.legs?.plans[slot];
        const plan = this.plans[slot];
        if (!plan || !legs || legs.postures.length === 0) return null;
        if (this.stands(slot)) return null;
        const c = count + STEP_AHEAD;
        const index = eventIndexAt(plan, c);
        const pose = legPoseAt(legs, plan.events, index, c, STEP_AHEAD);
        return pose && bodyOfLegs(pose);
    }

    /** Glides slot `slot`'s upper body at plan clock `planCount`, if it glides at all. */
    private glide(slot: number, plan: MarcherPlan | null, planCount: number) {
        if (!this.steady[slot]) return;
        const s = this.shift;
        if (plan) {
            const composer = this.bodies.composer;
            upperBodySway(
                plan,
                planCount,
                this.bodies.bake.rows,
                composer.animSource(),
                this.bodies.bake.bones,
                composer.setup.anchorHorn,
                STEP_AHEAD,
                s,
            );
        } else s[0] = s[1] = s[2] = 0;
        this.bodies.setUpperShift(slot, s[0], s[1], s[2]);
    }

    /**
     * At show count clock `count`: switches clips where needed and replaces
     * each placed slot's position in `xz`, which the caller fills with the
     * drill position `STEP_AHEAD` counts later, with its body position, and
     * its heading in `headings`: the whole performer turns (Facing).
     *
     * A slot playing a pit instrument (`players`, from `assignPlayers`) holds
     * its playing pose instead, still: its place and heading are the
     * instrument's, which the caller writes after (`writePlayers`).
     *
     * A slot on a podium (`onPodium`, from `writeOnPodiums`) holds its
     * podium stance (attention until that's baked) while its place and
     * heading follow the plan, for the caller to stand it on the deck
     * (`writePodiumStands`). Off the podium it plays its plan again.
     */
    update(
        count: number,
        xz: Float32Array,
        placed: Uint8Array,
        headings?: Float32Array,
        players?: Int32Array,
        onPodium?: Uint8Array,
        /** Paused: built changes may switch in anywhere, at once. */
        paused = false,
    ): void {
        const out = this.out;
        const planCount = count + STEP_AHEAD;
        this.pickChanges(planCount, paused || this.freeNext);
        this.freeNext = false;
        this.frames++;
        for (let i = 0; i < this.plans.length; i++) {
            const plan = this.plans[i];
            if (!plan || plan.events.length === 0) continue;
            const playing = !!players && players[i] >= 0 && this.holdPlaying(i);
            this.markPlaying(i, playing);
            if (playing) {
                this.glide(i, null, planCount);
                continue;
            }
            const index = eventIndexAt(plan, planCount, this.cursor[i]);
            const podium = !!onPodium && !!onPodium[i] && this.holdPodium(i);
            const work = podium ? null : this.legsAt(i, plan, index, planCount);
            const wasGiving = this.giving[i] === 1;
            this.giving[i] = work ? 1 : 0;
            if (podium) {
                // stands in the podium stance; placed and turned below
            } else if (work) {
                this.bodies.setClip(i, work);
                this.cursor[i] = index;
            } else if (
                wasGiving ||
                index !== this.cursor[i] ||
                plan.events[index].kind === "crossfade" ||
                plan.events[index].handoff
            ) {
                this.apply(i, plan, index, planCount);
                this.cursor[i] = index;
            }
            this.glide(i, podium ? null : plan, planCount);
            if (headings) headings[i] = headingAt(plan, planCount);
            if ((i + this.frames) % TRAVEL_READ_FRAMES === 0)
                plan.travel?.at(planCount + 1);
            if (!placed[i]) continue;
            bodyAt(
                this.manifest,
                plan,
                index,
                planCount,
                xz[i * 2],
                xz[i * 2 + 1],
                out,
            );
            xz[i * 2] = out.x;
            xz[i * 2 + 1] = out.z;
        }
        // (after who stands on what is known)
        this.updateHorns(count);
    }

    /**
     * The closed position at show count clock `count`, for a paused show:
     * every marcher stands at attention, feet together, on its dot. The
     * caller fills `xz` with the drill position at `count` itself (not
     * `STEP_AHEAD` counts later), and it stays there. Each marcher faces its
     * Facing at that count (the plan's heading `STEP_AHEAD` counts later, as
     * in `update`), on the dot it stands on; the Horn/Equipment channel is
     * what `update` would show then. A slot whose attention row
     * isn't baked yet keeps the clip it last had. The next `update` writes
     * every slot's clip again. A slot playing a pit instrument (`players`)
     * holds its playing pose, and one on a podium (`onPodium`) its podium
     * stance, as in `update`.
     */
    updateClosed(
        count: number,
        headings?: Float32Array,
        players?: Int32Array,
        onPodium?: Uint8Array,
    ): void {
        // standing still: the changes built by now play from here, which a flag's silk shows
        // already (`feetPlayAt`), and the next `update` plays those built by then
        this.freeNext = true;
        this.lastPlanC = count + STEP_AHEAD;
        if (this.live) this.choose(this.live, this.lastPlanC, true);
        const rows = this.bodies.bake.rows;
        for (let i = 0; i < this.plans.length; i++) {
            const plan = this.plans[i];
            if (!plan || plan.events.length === 0) continue;
            // the plan's headings carry its one-count lead, as `update` reads them: the
            // facing at the dot's own count (#1405)
            if (headings) headings[i] = headingAt(plan, count + STEP_AHEAD);
            // standing still, nothing sways
            this.glide(i, null, count);
            const playing = !!players && players[i] >= 0 && this.holdPlaying(i);
            this.markPlaying(i, playing);
            if (playing) continue;
            if (onPodium && onPodium[i] && this.holdPodium(i)) continue;
            const planC = count + STEP_AHEAD;
            const work = this.legsAt(i, plan, eventIndexAt(plan, planC), planC);
            const wasGiving = this.giving[i] === 1;
            this.giving[i] = work ? 1 : 0;
            if (work) {
                this.bodies.setClip(i, work);
                this.cursor[i] = CLOSED;
                continue;
            }
            const row = rows[this.attention[i]];
            if (!row) continue; // not baked yet: keeps its last clip
            if (this.cursor[i] !== CLOSED || wasGiving)
                this.bodies.setClip(i, {
                    row,
                    row2: null,
                    weight: 0,
                    phase: 0,
                    rate: 1,
                    legYaw: 0,
                });
            // `update` finds the event again and writes its clip
            this.cursor[i] = CLOSED;
        }
        this.updateHorns(count);
    }

    /**
     * Turns each eyes-front slot's head from its chest toward the front (`eyesFrontYaw`) for
     * where it finally faces, `headings`: call it after everything that writes them (`update`
     * or `updateClosed`, pit players and podium stands). A slot playing a pit instrument
     * (`players`) looks at the instrument it faces, its head on its chest.
     */
    writeHeads(headings: Float32Array, players?: Int32Array): void {
        for (let i = 0; i < this.plans.length; i++) {
            if (!this.eyesFront[i]) continue;
            const playing = players !== undefined && players[i] >= 0;
            this.bodies.setHeadYaw(i, playing ? 0 : eyesFrontYaw(headings[i]));
        }
    }

    /** Puts the mallets in slot `i`'s hands while it holds the playing pose, and takes them out after. */
    private markPlaying(i: number, playing: boolean): void {
        const now = playing ? 1 : 0;
        if (this.playingNow[i] === now) return;
        this.playingNow[i] = now;
        this.bodies.setPlaying(i, playing);
    }

    /**
     * Stands slot `i` in its playing pose, if that row is baked: false
     * leaves it on its plan. The next `update` off the spot finds its event
     * again and writes its clip.
     */
    private holdPlaying(i: number): boolean {
        if (this.cursor[i] === PLAYING) return true;
        const row = this.bodies.bake.rows[this.playing[i]];
        if (!row) return false;
        this.bodies.setClip(i, {
            row,
            row2: null,
            weight: 0,
            phase: 0,
            rate: 1,
            legYaw: 0,
        });
        this.cursor[i] = PLAYING;
        return true;
    }

    /**
     * Stands slot `i` in its podium stance, or at attention while that row
     * isn't baked: false, with neither baked, leaves it on its plan. Writes
     * the clip once while it stays on the podium, and again when the stance
     * gets baked. The next `update` off the podium finds its event again and
     * writes its clip.
     */
    private holdPodium(i: number): boolean {
        if (this.cursor[i] === ON_PODIUM) return true;
        const rows = this.bodies.bake.rows;
        const stance = rows[this.podium[i]];
        if (!stance && this.cursor[i] === ON_PODIUM_ATTENTION) return true;
        const row = stance ?? rows[this.attention[i]];
        if (!row) return false;
        this.bodies.setClip(i, {
            row,
            row2: null,
            weight: 0,
            phase: 0,
            rate: 1,
            legYaw: 0,
        });
        this.cursor[i] = stance ? ON_PODIUM : ON_PODIUM_ATTENTION;
        return true;
    }

    /** The first event of the run in which slot `slot` holds the piece it holds now. */
    private runStart(slot: number): number {
        const events = this.horns[slot]?.events ?? [];
        let i = Math.min(this.hornCursor[slot], events.length - 1);
        if (i < 0) return 0;
        const held = heldBy(events[i]);
        while (i > 0 && heldBy(events[i - 1]) === held) i--;
        return i;
    }

    /**
     * What slot `slot`'s Horn/Equipment channel plays at count clock
     * `count`, the piece it holds now taken as held all along: before it was
     * picked up, what it was picked up in. Null for nothing of its own,
     * undefined for a slot with no events.
     */
    heldPlayAt(slot: number, count: number): ChannelPlay | null | undefined {
        const h = this.horns[slot];
        const e = this.heldEventAt(slot, count);
        if (!h || !e) return undefined;
        const family = "held" in e ? e.family : h.family;
        return family ? this.hornPlayOf(slot, e, family, count) : null;
    }

    /** How far what {@link heldPlayAt} has it play then holds its silk in the plane its pole turns in, 0 to 1, and to 2 where it opens out (`silkInPlaneAt`). */
    inPlaneAt(slot: number, count: number): number {
        const events = this.horns[slot]?.events ?? [];
        if (events.length === 0) return 0;
        const first = this.runStart(slot);
        const at = Math.max(hornEventAt(events, count), first);
        return silkInPlaneAt(events, at, count, first);
    }

    /** The event slot `slot` plays at `count`, its piece now held all along; undefined for a slot with none. */
    private heldEventAt(
        slot: number,
        count: number,
    ): HornEvent | HeldHornEvent | undefined {
        const events = this.horns[slot]?.events ?? [];
        return events[
            Math.max(hornEventAt(events, count), this.runStart(slot))
        ];
    }

    /**
     * What slot `slot`'s Feet play by its plan at count clock `count`,
     * whatever the count now; undefined while it holds a pose of its own
     * instead (an instrument's, a podium's), or for a row not baked yet. A
     * performer standing closed for a paused show plays their plan here.
     */
    feetPlayAt(slot: number, count: number): FeetPlay | undefined {
        const plan = this.plans[slot];
        if (!plan || plan.events.length === 0) return undefined;
        if (this.stands(slot)) return undefined;
        const c = count + STEP_AHEAD;
        const index = eventIndexAt(plan, c);
        return (
            this.legsAt(slot, plan, index, c) ??
            feetPlayOf(
                plan.events[index],
                this.bodies.bake.rows,
                c,
                STEP_AHEAD,
            ) ??
            undefined
        );
    }

    /** Changes when slot `slot`'s {@link heldPlayAt} or {@link feetPlayAt} answer differently for the same count. */
    pastKey(slot: number): number {
        const at = this.cursor[slot];
        return this.runStart(slot) * 8 + (at < CLOSED ? -at : 0);
    }

    /**
     * Switches each slot's Horn/Equipment channel where its event changes
     * (or a long spin's middle loop comes round again),
     * and the piece it draws where an Equipment cue changes it. Horn timing
     * is the show's own clock: a state lands on its count's click, not on
     * the plan clock the feet run a count ahead on.
     */
    private updateHorns(count: number): void {
        for (let i = 0; i < this.horns.length; i++) {
            const h = this.horns[i];
            if (!h || h.events.length === 0) continue;
            const index = hornEventAt(h.events, count, this.hornCursor[i]);
            const e = h.events[index];
            // on a podium's stance or off it the hands are elsewhere, in a posture
            const stood = e.body !== undefined && this.stands(i) ? 1 : 0;
            const behind = workBehind(e, count);
            if (
                index === this.hornCursor[i] &&
                stood === this.hornStood[i] &&
                behind === this.hornBehind[i]
            )
                continue;
            this.hornCursor[i] = index;
            this.hornStood[i] = stood;
            this.hornBehind[i] = behind;
            const family = "held" in e ? e.family : h.family;
            this.bodies.setHorn(
                i,
                family ? this.hornPlayOf(i, e, family, count) : null,
            );
            if ("held" in e) this.bodies.setHeld(i, e.held);
        }
    }
}
