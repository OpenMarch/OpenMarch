import { describe, expect, it, vi } from "vitest";
import {
    pixelsToWorld,
    type CueInput,
    type PerformerCarry,
} from "@openmarch/core";
import fs from "node:fs";
import path from "node:path";
import type { Manifest } from "@/view3d/render/step-blend.js";
import { fakeShowPositions, type Track } from "@/view3d/__test__/fakePositions";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { buildCountClock } from "@/view3d/core/marchers/countClock";
import { eventRows, headingAt } from "@/view3d/core/marchers/planner";
import {
    changesSettled,
    bandMovingCounts,
    compileWindowCues,
    MarcherMotion,
    planShow,
    STEP_AHEAD,
} from "../marchers/marcherMotion";
import { LiveSiteIndex } from "../marchers/liveSites";
import { CUE_LEAD } from "@/view3d/core/marchers/cueInputs";
import {
    hornEventAt,
    planHornChannel,
    type HornEvent,
} from "@/view3d/core/marchers/hornChannel";
import { planMarcher } from "@/view3d/core/marchers/planner";
import { BODY_WORK_CLIP, SWAY_CLIP } from "@/view3d/core/guard/bodyWork";
import { hornRowsOf } from "../marchers/hornRows";
import { legRowsOf, planLowerBody } from "@/view3d/core/marchers/lowerBody";
import type { HoldFamily } from "@/view3d/core/instruments/holds";
import { PODIUM_CLIP } from "@/view3d/core/props/platformLift";
import type { MarcherBodies } from "../marchers/marcherBodies";
import type { MarcherClip } from "@/view3d/render/instanced-marchers.js";

const manifest = JSON.parse(
    fs.readFileSync(
        path.resolve(__dirname, "../../../assets/om-pose/manifest.json"),
        "utf8",
    ),
) as Manifest;
const fp = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
// 16 counts at 120 bpm
const clock = buildCountClock(
    Array.from({ length: 16 }, (_, k) => ({
        timestamp: k * 0.5,
        duration: 0.5,
    })),
);

/** A marcher holding at (x, y) px, moving dy px over counts 4-12. */
function track(x: number, y: number, dy: number): Track {
    return (ms) => {
        const t = Math.min(Math.max((ms - 2000) / 4000, 0), 1);
        return { x, y: y + t * dy };
    };
}

/** The show's positions with marchers 1, 2 and 3 on these tracks. */
const show = (tracks: Track[]) =>
    fakeShowPositions(new Map(tracks.map((t, i) => [i + 1, t])));

describe("planning the show", () => {
    const ids = [1, 2, 3];
    const lines = [
        track(800, 500, 90),
        track(830, 500, 90),
        track(860, 500, 0),
    ];
    const first = planShow(
        ids,
        show(lines),
        [1, 1, 1],
        clock,
        fp,
        manifest,
        null,
    );

    it("plans every marcher the first time", () => {
        expect(first.replanned).toBe(3);
        expect(first.plans.every((p) => p !== null)).toBe(true);
    });

    // This used to expect automatic mark time while others move; stand is
    // the hold default now (performer-behavior.md section 3).
    it("stands still for the marcher who holds while others move", () => {
        const clips = first.plans[2]!.events.map((e) => e.clip);
        expect(clips).toEqual(["attention"]);
    });

    it("reuses the plans of marchers whose drill didn't change", () => {
        const edited = [lines[0], track(830, 500, 120), lines[2]];
        const next = planShow(
            ids,
            show(edited),
            [1, 1, 1],
            clock,
            fp,
            manifest,
            null,
            first,
        );
        expect(next.replanned).toBe(1);
        expect(next.plans[0]).toBe(first.plans[0]);
        expect(next.plans[1]).not.toBe(first.plans[1]);
        expect(next.plans[2]).toBe(first.plans[2]);
    });

    it("keeps a holding marcher's plan when the others stop moving", () => {
        // no more band rests: a holder's plan doesn't depend on the others
        const still = [track(800, 500, 0), track(830, 500, 0), lines[2]];
        const next = planShow(
            ids,
            show(still),
            [1, 1, 1],
            clock,
            fp,
            manifest,
            null,
            first,
        );
        expect(next.replanned).toBe(2);
        expect(next.plans[2]).toBe(first.plans[2]);
    });

    it("plans everyone again when the tempo changes", () => {
        const faster = buildCountClock(
            Array.from({ length: 16 }, (_, k) => ({
                timestamp: k * 0.4,
                duration: 0.4,
            })),
        );
        const next = planShow(
            ids,
            show(lines),
            [1, 1, 1],
            faster,
            fp,
            manifest,
            null,
            first,
        );
        expect(next.replanned).toBe(3);
    });

    it("skips re-sampling drill when positions, clock and field are unchanged", () => {
        const positions = show(lines);
        const spy = vi.spyOn(positions, "positionInto");
        const initial = planShow(
            ids,
            positions,
            [1, 1, 1],
            clock,
            fp,
            manifest,
            null,
        );
        expect(spy).toHaveBeenCalled();
        spy.mockClear();

        // the same inputs: every plan is kept, and the drill isn't sampled again
        const replanned = planShow(
            ids,
            positions,
            [1, 1, 1],
            clock,
            fp,
            manifest,
            null,
            initial,
        );
        expect(spy).not.toHaveBeenCalled();
        expect(replanned.replanned).toBe(0);
        expect(replanned.plans).toEqual(initial.plans);

        // A new manifest instance invalidates cached plans without re-sampling drill
        const nextManifest: Manifest = Array.isArray(manifest)
            ? [...manifest]
            : { ...manifest, clips: [...manifest.clips] };
        const withNewManifest = planShow(
            ids,
            positions,
            [1, 1, 1],
            clock,
            fp,
            nextManifest,
            null,
            replanned,
        );
        expect(spy).not.toHaveBeenCalled();
        expect(withNewManifest.replanned).toBe(3);
    });
});

describe("planning from the window's cues", () => {
    const ids = [1, 2];
    const lines = show([track(800, 500, 90), track(830, 500, 90)]);
    const beats = Array.from({ length: 16 }, (_, k) => ({
        id: 50 + k,
        timestamp: k * 0.5,
        duration: 0.5,
    }));
    const marchers = ids.map((id) => ({ id, section: "Trumpet" }));

    it("puts the cue counts and the plan clock one count apart, as the window plays them", () => {
        expect(CUE_LEAD).toBe(STEP_AHEAD);
    });

    it("steps off on the show's default foot", () => {
        const right = planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            compileWindowCues(marchers, beats, "right"),
        );
        const moves = right.plans[0]!.events.filter((e) => e.kind !== "rest");
        expect(moves.length).toBeGreaterThan(0);
        expect(moves.every((e) => e.foot === "right")).toBe(true);
        const left = planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            compileWindowCues(marchers, beats, "left"),
        );
        expect(left.plans[0]!.events.every((e) => e.foot === "left")).toBe(
            true,
        );
    });

    it("plans again when the cues change", () => {
        const cues = compileWindowCues(marchers, beats, "left");
        const first = planShow(ids, lines, [1, 1], clock, fp, manifest, cues);
        const same = planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            cues,
            first,
        );
        expect(same.replanned).toBe(0);
        const next = planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            compileWindowCues(marchers, beats, "right"),
            first,
        );
        expect(next.replanned).toBe(2);
    });

    describe("after a cue edit", () => {
        const guard = [1, 2].map((id) => ({ id, section: "Color Guard" }));
        const cue = (change: Partial<CueInput>): CueInput => ({
            id: 1,
            type: "position",
            beatId: 53,
            value: "builtin:flag.toss",
            settings: { turns: 2 },
            length: 2,
            marcherIds: [1],
            ...change,
        });
        const compile = (cues: CueInput[]) =>
            compileWindowCues(guard, beats, "left", {
                cues,
                carries: () => "flag" as PerformerCarry,
            });
        const plan = (
            cues: ReturnType<typeof compile>,
            previous: ReturnType<typeof planShow> | null = null,
        ) => planShow(ids, lines, [1, 1], clock, fp, manifest, cues, previous);
        /** Edits `before` into `after`: who is planned again, and that it is what a fresh plan gives */
        const edit = (before: CueInput[], after: CueInput[]) => {
            const compiled = compile(after);
            const next = plan(compiled, plan(compile(before)));
            const fresh = plan(compiled);
            next.plans.forEach((p, i) => {
                expect(p!.events).toEqual(fresh.plans[i]!.events);
                expect(p!.headings).toEqual(fresh.plans[i]!.headings);
                for (let c = 0; c <= 16; c += 0.25)
                    expect(headingAt(p!, c)).toBe(
                        headingAt(fresh.plans[i]!, c),
                    );
            });
            return next.replanned;
        };

        it("keeps every plan when a Position cue moves", () => {
            const moved = cue({ beatId: 54 });
            const at = (c: CueInput) =>
                compile([c]).compiled.segments(1, "position");
            expect(at(moved)).not.toEqual(at(cue({})));
            expect(edit([cue({})], [moved])).toBe(0);
        });

        it.each([
            ["Facing", "facing", "builtin:facing.angle", { degrees: 90 }],
            ["Posture", "posture", "builtin:posture.kneel", {}],
        ])(
            "plans again only the performers whose %s changed",
            (_, type, value, settings) => {
                const added = cue({ type, value, settings, length: null });
                const seen = compile([added]).compiled.segments(
                    1,
                    type as "facing",
                );
                expect(seen.some((s) => s.value === value)).toBe(true);
                expect(edit([], [added])).toBe(1);
                expect(edit([added], [])).toBe(1);
            },
        );

        it("keeps facing the direction of travel when a Position cue moves", () => {
            const travel = cue({
                id: 2,
                type: "facing",
                value: "builtin:facing.travel",
                settings: {},
                length: null,
            });
            expect(plan(compile([travel])).plans[0]!.travel).toBeDefined();
            expect(edit([travel, cue({})], [travel, cue({ beatId: 54 })])).toBe(
                0,
            );
        });

        it("plans again when what holds do changes", () => {
            const compileHolds = (holdWhileBandMoves: "stand" | "markTime") =>
                compileWindowCues(guard, beats, "left", {
                    bandMoving: new Uint8Array(16).fill(1),
                    holdWhileBandMoves,
                });
            const marking = compileHolds("markTime");
            const next = plan(marking, plan(compileHolds("stand")));
            expect(next.replanned).toBe(2);
            next.plans.forEach((p, i) =>
                expect(p!.events).toEqual(plan(marking).plans[i]!.events),
            );
        });

        it("turns the performer whose Facing changed", () => {
            const turned = cue({
                type: "facing",
                value: "builtin:facing.angle",
                settings: { degrees: 90 },
                length: null,
            });
            const before = plan(compile([]));
            const after = plan(compile([turned]), before);
            expect(after.plans[0]!.headings[16]).toBeCloseTo(Math.PI / 2);
            expect(after.plans[1]).toBe(before.plans[1]);
        });

        it("plans again only the performers whose Facing settings changed", () => {
            const point = (x: number) =>
                cue({
                    type: "facing",
                    value: "builtin:facing.point",
                    settings: { x, y: 545 },
                    length: null,
                });
            expect(edit([point(2000)], [point(300)])).toBe(1);
        });
    });
});

describe("mark time on holds", () => {
    // Marchers 1 and 2 move over counts 4-12; marcher 3 holds all show
    const ids = [1, 2, 3];
    const positions = show([
        track(800, 500, 90),
        track(830, 500, 90),
        track(860, 500, 0),
    ]);
    const beats = Array.from({ length: 16 }, (_, k) => ({
        id: 50 + k,
        timestamp: k * 0.5,
        duration: 0.5,
    }));
    const marchers = ids.map((id) => ({ id, section: "Snare" }));
    const bandMoving = bandMovingCounts(ids, positions, clock, fp);
    const plans = planShow(
        ids,
        positions,
        [1, 1, 1],
        clock,
        fp,
        manifest,
        compileWindowCues(marchers, beats, "left", {
            bandMoving,
            holdWhileBandMoves: "markTime",
        }),
    ).plans;
    const holder = plans[2]!.events;
    /** Marcher 3's events with the compile's inputs `inputs`. */
    const holderWith = (
        inputs: NonNullable<Parameters<typeof compileWindowCues>[3]>,
    ) =>
        planShow(
            ids,
            positions,
            [1, 1, 1],
            clock,
            fp,
            manifest,
            compileWindowCues(marchers, beats, "left", inputs),
        ).plans[2]!.events;

    it("finds the counts on which anyone travels", () => {
        expect(Array.from(bandMoving)).toEqual([
            0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0,
        ]);
    });

    it("stands on every hold by default, even while the band moves (ADR 0015 D-5)", () => {
        const still = holderWith({ bandMoving });
        expect(still.every((e) => !e.clip.includes("marktime"))).toBe(true);
        expect(still[0]!.clip.startsWith("attention")).toBe(true);
    });

    it("a hold's own style marks time over its counts, whatever the show setting", () => {
        // Counts 0-3: the whole band holds, where the show setting would stand anyway
        const own = holderWith({
            bandMoving,
            holdStyles: [{ marcherId: 3, from: 0, to: 4, style: "markTime" }],
        });
        // It steps off into mark time from the first count, and halts where the hold ends
        expect(own[0]!.clip).toContain("marktime");
        expect(
            own.find((e) => e.kind === "rest" && e.clip.startsWith("marktime")),
        ).toBeDefined();
        expect(own.at(-1)!.clip.startsWith("attention")).toBe(true);
        // The other way: the show marks time while the band moves, this hold stands
        const stands = holderWith({
            bandMoving,
            holdWhileBandMoves: "markTime",
            holdStyles: [{ marcherId: 3, from: 0, to: 16, style: "stand" }],
        });
        expect(stands.every((e) => !e.clip.includes("marktime"))).toBe(true);
    });

    it("with the show set to mark time: marks time while the band moves, and stands while it holds", () => {
        expect(holder.some((e) => e.clip.startsWith("marktime"))).toBe(true);
        expect(holder[0]!.clip.startsWith("attention")).toBe(true);
        expect(holder.at(-1)!.clip.startsWith("attention")).toBe(true);
    });

    it("stands throughout without the band's moving counts", () => {
        const still = planShow(
            ids,
            positions,
            [1, 1, 1],
            clock,
            fp,
            manifest,
            compileWindowCues(marchers, beats, "left"),
        ).plans[2]!.events;
        expect(still.every((e) => !e.clip.includes("marktime"))).toBe(true);
    });
});

describe("planning from compiled cues", () => {
    const ids = [1, 2];
    const lines = show([track(800, 500, 90), track(830, 500, 90)]);
    const beats = Array.from({ length: 16 }, (_, k) => ({
        id: 50 + k,
        timestamp: k * 0.5,
        duration: 0.5,
    }));
    const marchers = ids.map((id) => ({ id, section: "Trumpet" }));
    // The window's compile, given the show's stored cues
    const compiled = (
        cues: CueInput[],
        carries: (id: number) => PerformerCarry = () => "none",
    ) => compileWindowCues(marchers, beats, "left", { cues, carries });
    const facing = (
        value: string,
        extra: Partial<CueInput> = {},
    ): CueInput => ({
        id: 1,
        type: "facing",
        // count 8
        beatId: 58,
        value,
        transition: 1,
        marcherIds: ids,
        ...extra,
    });
    const headingsOf = (cues: CueInput[]) =>
        planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            compiled(cues),
        ).plans.map((p) => p!.headings);

    it("turns to a Facing cue from its count", () => {
        const [first] = headingsOf([facing("builtin:facing.back")]);
        // the plan runs a count ahead (CUE_LEAD): the back facing is drawn from boundary 9
        expect(first![2]).toBeCloseTo(0);
        expect(Math.abs(first![12])).toBeCloseTo(Math.PI);
    });

    it("plays a Position cue on carriers' Horn channel", () => {
        const down: CueInput = {
            id: 2,
            type: "position",
            // count 8
            beatId: 58,
            value: "builtin:horn.down",
            marcherIds: ids,
        };
        const cues = compiled([down], (id) => (id === 1 ? "winds" : "none"));
        const plan = (id: number) =>
            planHornChannel(cues.compiled.segments(id, "position"), {
                defaultState: "up",
                secondsPerCount: () => 0.5,
            });
        const carrier = plan(1);
        expect(carrier[0].state).toBe("up");
        expect(carrier[hornEventAt(carrier, 12)].state).toBe("carry");
        // a cue that doesn't fit what a marcher carries leaves the hold alone
        const bare = plan(2);
        expect(bare[hornEventAt(bare, 12)].state).toBe("up");
    });

    it("reaches only the performers a cue stores", () => {
        const [named, other] = headingsOf([
            facing("builtin:facing.back", { marcherIds: [1] }),
        ]);
        expect(Math.abs(named![12])).toBeCloseTo(Math.PI);
        expect(other![12]).toBeCloseTo(0);
    });

    it("ignores a momentary Facing cue: facing is lasting only (#993)", () => {
        const [first] = headingsOf([
            facing("builtin:facing.back", { length: 4 }),
        ]);
        expect(first![10]).toBeCloseTo(0);
        expect(first![14]).toBeCloseTo(0);
    });

    it("leads a Facing turn into its count and spins the long way round (#993)", () => {
        // a 360° spin on count 12, over the 4 counts before (a transition of 5, counted
        // inclusively): from count 8, boundary 9, to count 12
        const [first] = headingsOf([
            facing("builtin:facing.angle", {
                settings: { degrees: 360 },
                transition: 5,
                beatId: 62,
            }),
        ]);
        expect(first![9]).toBeCloseTo(0);
        expect(first![10]).toBeCloseTo(Math.PI / 2);
        expect(first![11]).toBeCloseTo(Math.PI);
        expect(first![13]).toBeCloseTo(2 * Math.PI);
    });

    it("faces a Facing turn's angle at each count while paused, as while playing (#1405)", () => {
        // the same spin: 0 on count 8, a quarter turn a count, 360° on count 12
        const plans = planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            compiled([
                facing("builtin:facing.angle", {
                    settings: { degrees: 360 },
                    transition: 5,
                    beatId: 62,
                }),
            ]),
        ).plans;
        const m = new MarcherMotion(plans, manifest, {
            bake: { rows: {} },
            setClip() {},
        } as unknown as MarcherBodies);
        const paused = new Float32Array(2);
        for (const [count, angle] of [
            [8, 0],
            [9, Math.PI / 2],
            [10, Math.PI],
            [11, (3 * Math.PI) / 2],
            [12, 2 * Math.PI],
        ]) {
            m.updateClosed(count, paused);
            expect(paused[0]).toBeCloseTo(angle, 5);
            // what playing faces at the same count
            expect(paused[0]).toBeCloseTo(
                headingAt(plans[0]!, count + STEP_AHEAD),
                5,
            );
        }
    });

    it("ignores a cue of a type this build doesn't know", () => {
        const plain = headingsOf([]);
        const withUnknown = headingsOf([
            { ...facing("builtin:lights.on"), type: "lights" },
        ]);
        expect(withUnknown).toEqual(plain);
    });

    it("reads a Facing point in field coordinates, like the dots", () => {
        const point = { x: 2000, y: 545 };
        const [first] = headingsOf([
            facing("builtin:facing.point", { settings: point }),
        ]);
        const target = pixelsToWorld(fp, point);
        const at = pixelsToWorld(fp, { x: 800, y: 590 });
        expect(first![16]).toBeCloseTo(
            Math.atan2(target.x - at.x, target.z - at.z),
        );
    });

    it("plans again when the dot modes change", () => {
        const cues = compileWindowCues(marchers, beats, "left");
        const foot = planShow(ids, lines, [1, 1], clock, fp, manifest, cues);
        const body = planShow(
            ids,
            lines,
            [1, 1],
            clock,
            fp,
            manifest,
            cues,
            foot,
            new Array(16).fill("body"),
        );
        expect(body.replanned).toBe(2);
    });
});

describe("playing a crossfade", () => {
    // 4 counts of 12-to-5 forward, then 4 counts sliding toward the 50 (no change clip)
    const step = 4.572 / 12;
    const positions = new Float64Array(2 * 10);
    let x = 10;
    let z = -20;
    for (let k = 0; k < 10; k++) {
        positions[k * 2] = x;
        positions[k * 2 + 1] = z;
        if (k < 4) z += step;
        else if (k < 8) x -= step;
    }
    const plan = planMarcher({
        manifest,
        heightClass: 1,
        heading: 0,
        positions,
        bpm: new Float64Array(9).fill(120),
    });
    const fade = plan.events.find((e) => e.kind === "crossfade")!;

    function motion() {
        const writes: { slot: number; clip: MarcherClip }[] = [];
        const rows: Record<
            string,
            { row: number; frames: number; counts: number }
        > = {};
        for (const e of plan.events) {
            const [a, b] = eventRows(e);
            rows[a] = { row: 0, frames: 60, counts: 2 };
            if (b) rows[b] = { row: 1, frames: 60, counts: 2 };
        }
        const bodies = {
            bake: { rows },
            setClip(slot: number, clip: MarcherClip) {
                writes.push({ slot, clip });
            },
        } as unknown as MarcherBodies;
        const m = new MarcherMotion([plan], manifest, bodies);
        const xz = new Float32Array(2);
        const placed = Uint8Array.from([1]);
        return { m, writes, xz, placed };
    }

    it("swaps to the new loop and leg turn on the count", () => {
        const { m, writes, xz, placed } = motion();
        const [y0, y1] = fade.legYaw as [number, number, number, number];
        expect(fade.fadeEnd).toBe(fade.fadeStart);
        // show counts: the plan runs STEP_AHEAD counts ahead of them
        const at = (planCount: number) => planCount - STEP_AHEAD;
        m.update(at(fade.fadeStart - 0.25), xz, placed); // before the count: the old loop as is
        m.update(at(fade.fadeStart + 0.01), xz, placed); // just after: the new one whole
        m.update(at(fade.fadeStart + 0.4), xz, placed);
        const ws = writes.map((w) => w.clip.weight);
        expect(ws[0]).toBe(0);
        expect(writes[0].clip.legYaw).toBeCloseTo(y0, 9);
        expect(ws[1]).toBe(1);
        expect(writes[1].clip.legYaw).toBeCloseTo(y1, 9);
        expect(ws[2]).toBe(1);
    });

    it("writes a loop once, not every frame", () => {
        const { m, writes, xz, placed } = motion();
        m.update(1.25 - STEP_AHEAD, xz, placed);
        m.update(1.5 - STEP_AHEAD, xz, placed);
        m.update(1.75 - STEP_AHEAD, xz, placed);
        expect(writes.length).toBe(1);
    });
});

describe("playing a slot's rows", () => {
    // 4 counts of 8-to-5 forward, then a hold
    const positions = new Float64Array(2 * 6);
    for (let k = 0; k < 6; k++) {
        positions[k * 2] = 0;
        positions[k * 2 + 1] = -20 + Math.min(k, 4) * 0.5715;
    }
    const plan = planMarcher({
        manifest,
        heightClass: 1,
        positions,
        heading: 0,
        bpm: new Float64Array(5).fill(120),
    });
    const rows: Record<
        string,
        { row: number; frames: number; counts: number }
    > = {};
    let r = 0;
    for (const e of plan.events) {
        rows[e.clip] = { row: r++, frames: 60, counts: 2 };
        if (e.clip2) rows[e.clip2] = { row: r++, frames: 60, counts: 2 };
    }

    function motion() {
        const writes: { slot: number; clip: MarcherClip }[] = [];
        const bodies = {
            bake: { rows },
            setClip(slot: number, clip: MarcherClip) {
                writes.push({ slot, clip });
            },
        } as unknown as MarcherBodies;
        const m = new MarcherMotion([plan], manifest, bodies);
        return {
            m,
            writes,
            xz: new Float32Array(2),
            placed: Uint8Array.from([1]),
        };
    }

    it("looks Feet rows up by clip, whatever the slot carries", () => {
        const { m, writes, xz, placed } = motion();
        m.update(0.5 - STEP_AHEAD, xz, placed);
        expect(writes.length).toBe(1);
        expect(writes[0].clip.row).toBe(rows[plan.events[0].clip]);
    });

    it("writes a loop once, not every frame", () => {
        const { m, writes, xz, placed } = motion();
        m.update(1.25 - STEP_AHEAD, xz, placed);
        m.update(1.5 - STEP_AHEAD, xz, placed);
        m.update(1.75 - STEP_AHEAD, xz, placed);
        expect(writes.length).toBe(1);
    });
});

describe("landing each foot on its click", () => {
    // a hold, 4 counts of 8-to-5 forward, then 3 holds: a step-off, loops, a halt
    const positions = new Float64Array(2 * 9);
    for (let k = 0; k < 9; k++) {
        positions[k * 2] = 0;
        positions[k * 2 + 1] = -20 + Math.min(Math.max(k - 1, 0), 4) * 0.5715;
    }
    const plan = planMarcher({
        manifest,
        heightClass: 1,
        positions,
        heading: 0,
        bpm: new Float64Array(8).fill(120),
    });
    const rows: Record<
        string,
        { row: number; frames: number; counts: number }
    > = {};
    let r = 0;
    for (const e of plan.events) {
        rows[e.clip] = { row: r++, frames: 60, counts: 2 };
        if (e.clip2) rows[e.clip2] = { row: r++, frames: 60, counts: 2 };
    }
    function motion() {
        const writes: { slot: number; clip: MarcherClip }[] = [];
        const bodies = {
            bake: { rows },
            setClip(slot: number, clip: MarcherClip) {
                writes.push({ slot, clip });
            },
        } as unknown as MarcherBodies;
        const m = new MarcherMotion([plan], manifest, bodies);
        return {
            m,
            writes,
            xz: new Float32Array(2),
            placed: Uint8Array.from([1]),
        };
    }

    it("steps off during the count before the move, so the first foot lands on count 1's click", () => {
        // the move is counts 1..4 (drill boundary 1 to 5); the step-off is plan count 1
        const stepoff = plan.events.find((e) => e.clip.startsWith("stepoff"))!;
        expect(stepoff.count).toBe(1);
        const { m, writes, xz, placed } = motion();
        m.update(0.5, xz, placed); // show count 0, the hold's last count
        expect(writes[0].clip.row).toBe(rows[stepoff.clip]);
        // the shader plays clip time uCount + phase: plan time minus phaseStart
        expect(writes[0].clip.phase).toBeCloseTo(
            STEP_AHEAD - stepoff.phaseStart,
            9,
        );
    });

    it("plays the loop from its time 0 at count 1's click", () => {
        const loop = plan.events.find((e) => e.kind === "loop")!;
        const { m, writes, xz, placed } = motion();
        m.update(1.01, xz, placed);
        expect(writes[0].clip.row).toBe(rows[loop.clip]);
        // clip time at the click: 1 + phase is a whole number of loops (time 0)
        expect((1 + writes[0].clip.phase) % 2).toBeCloseTo(0, 9);
    });

    it("closes during the move's last count and stands still on the hold's click", () => {
        const { m, writes, xz, placed } = motion();
        m.update(4.5, xz, placed); // the move's last count: the close
        expect(writes.at(-1)!.clip.row).toBe(
            rows[plan.events.find((e) => e.clip.startsWith("halt"))!.clip],
        );
        m.update(5.01, xz, placed); // the hold's first count
        expect(writes.at(-1)!.clip.row).toBe(rows["attention"]);
    });
});

describe("the closed position while paused", () => {
    // a hold, 4 counts of 8-to-5 forward, then 3 holds
    const positions = new Float64Array(2 * 9);
    for (let k = 0; k < 9; k++) {
        positions[k * 2] = 0;
        positions[k * 2 + 1] = -20 + Math.min(Math.max(k - 1, 0), 4) * 0.5715;
    }
    const plan = planMarcher({
        manifest,
        heightClass: 1,
        positions,
        heading: 0,
        bpm: new Float64Array(8).fill(120),
    });
    const rows: Record<
        string,
        { row: number; frames: number; counts: number }
    > = { attention: { row: 0, frames: 60, counts: 2 } };
    let r = 1;
    for (const e of plan.events) {
        rows[e.clip] ??= { row: r++, frames: 60, counts: 2 };
        if (e.clip2) rows[e.clip2] ??= { row: r++, frames: 60, counts: 2 };
    }
    function motion() {
        const writes: { slot: number; clip: MarcherClip }[] = [];
        const bodies = {
            bake: { rows },
            setClip(slot: number, clip: MarcherClip) {
                writes.push({ slot, clip });
            },
        } as unknown as MarcherBodies;
        const m = new MarcherMotion(
            [plan],
            manifest,
            bodies,
            [],
            ["attention"],
        );
        return {
            m,
            writes,
            xz: new Float32Array(2),
            placed: Uint8Array.from([1]),
        };
    }

    it("stands at attention mid-move", () => {
        const { m, writes } = motion();
        m.updateClosed(2.5);
        expect(writes).toHaveLength(1);
        expect(writes[0].clip.row).toBe(rows["attention"]);
        expect(writes[0].clip.row2).toBeNull();
        expect(writes[0].clip.legYaw).toBe(0);
    });

    it("writes the attention clip once while it stays paused", () => {
        const { m, writes } = motion();
        m.updateClosed(2.5);
        m.updateClosed(2.75);
        expect(writes).toHaveLength(1);
    });

    it("faces the plan's heading a count on, as playing does (#1405)", () => {
        const { m } = motion();
        const closed = new Float32Array(1);
        m.updateClosed(2.5, closed);
        expect(closed[0]).toBe(headingAt(plan, 2.5 + STEP_AHEAD));
    });

    it("plays the step again on the next update", () => {
        const { m, writes, xz, placed } = motion();
        m.updateClosed(2.5);
        m.update(2.5, xz, placed);
        const loop = plan.events.find((e) => e.kind === "loop")!;
        expect(writes).toHaveLength(2);
        expect(writes[1].clip.row).toBe(rows[loop.clip]);
    });

    it("writes no clip when attention isn't baked yet", () => {
        const writes: unknown[] = [];
        const bodies = {
            bake: { rows: {} },
            setClip: (...args: unknown[]) => writes.push(args),
        } as unknown as MarcherBodies;
        const m = new MarcherMotion(
            [plan],
            manifest,
            bodies,
            [],
            ["attention"],
        );
        m.updateClosed(2.5);
        expect(writes).toHaveLength(0);
    });
});

describe("playing a pit instrument", () => {
    // a hold, 4 counts of 8-to-5 forward, then 3 holds
    const positions = new Float64Array(2 * 9);
    for (let k = 0; k < 9; k++) {
        positions[k * 2] = 0;
        positions[k * 2 + 1] = -20 + Math.min(Math.max(k - 1, 0), 4) * 0.5715;
    }
    const plan = planMarcher({
        manifest,
        heightClass: 1,
        positions,
        heading: 0,
        bpm: new Float64Array(8).fill(120),
    });
    const rows: Record<
        string,
        { row: number; frames: number; counts: number }
    > = { attention: { row: 0, frames: 60, counts: 2 } };
    let r = 1;
    for (const e of plan.events) {
        rows[e.clip] ??= { row: r++, frames: 60, counts: 2 };
        if (e.clip2) rows[e.clip2] ??= { row: r++, frames: 60, counts: 2 };
    }
    rows["playing"] = { row: r++, frames: 60, counts: 2 };
    function motion(playing = ["playing"]) {
        const writes: { slot: number; clip: MarcherClip }[] = [];
        const mallets: { slot: number; playing: boolean }[] = [];
        const bodies = {
            bake: { rows },
            setClip(slot: number, clip: MarcherClip) {
                writes.push({ slot, clip });
            },
            setPlaying(slot: number, on: boolean) {
                mallets.push({ slot, playing: on });
            },
        } as unknown as MarcherBodies;
        const m = new MarcherMotion(
            [plan],
            manifest,
            bodies,
            [],
            ["attention"],
            playing,
        );
        return {
            m,
            writes,
            mallets,
            xz: new Float32Array([3, 4]),
            placed: Uint8Array.from([1]),
            headings: new Float32Array([0.5]),
        };
    }
    const PLAYS = Int32Array.from([0]);
    const OFF = Int32Array.from([-1]);

    it("holds the playing pose, still, mid-move, leaving its place and heading to the snap", () => {
        const { m, writes, xz, placed, headings } = motion();
        m.update(2.5, xz, placed, headings, PLAYS);
        expect(writes).toHaveLength(1);
        expect(writes[0].clip.row).toBe(rows["playing"]);
        expect(writes[0].clip.row2).toBeNull();
        expect(writes[0].clip.legYaw).toBe(0);
        expect([...xz]).toEqual([3, 4]);
        expect(headings[0]).toBeCloseTo(0.5);
        // once, while it keeps playing
        m.update(2.75, xz, placed, headings, PLAYS);
        expect(writes).toHaveLength(1);
    });

    it("plays its step again off the spot", () => {
        const { m, writes, xz, placed } = motion();
        m.update(2.5, xz, placed, undefined, PLAYS);
        m.update(2.5, xz, placed, undefined, OFF);
        const loop = plan.events.find((e) => e.kind === "loop")!;
        expect(writes).toHaveLength(2);
        expect(writes[1].clip.row).toBe(rows[loop.clip]);
    });

    it("puts the mallets in its hands while it plays, once, and takes them out off the spot", () => {
        const { m, mallets, xz, placed } = motion();
        m.update(2.5, xz, placed, undefined, PLAYS);
        m.update(2.75, xz, placed, undefined, PLAYS);
        expect(mallets).toEqual([{ slot: 0, playing: true }]);
        m.update(3, xz, placed, undefined, OFF);
        expect(mallets).toEqual([
            { slot: 0, playing: true },
            { slot: 0, playing: false },
        ]);
    });

    it("holds no mallets while the playing pose isn't baked", () => {
        const { m, mallets, xz, placed } = motion(["not-baked"]);
        m.update(2.5, xz, placed, undefined, PLAYS);
        expect(mallets).toEqual([]);
    });

    it("holds the playing pose while paused too", () => {
        const { m, writes } = motion();
        m.updateClosed(2.5, undefined, PLAYS);
        expect(writes.map((w) => w.clip.row)).toEqual([rows["playing"]]);
        m.updateClosed(2.5, undefined, OFF);
        expect(writes.map((w) => w.clip.row)).toEqual([
            rows["playing"],
            rows["attention"],
        ]);
    });

    it("stays on its plan while the playing pose isn't baked", () => {
        const { m, writes, xz, placed } = motion(["not-baked"]);
        m.update(2.5, xz, placed, undefined, PLAYS);
        const loop = plan.events.find((e) => e.kind === "loop")!;
        expect(writes.map((w) => w.clip.row)).toEqual([rows[loop.clip]]);
    });
});

describe("standing on a podium", () => {
    // a hold, 4 counts of 8-to-5 forward, then 3 holds
    const positions = new Float64Array(2 * 9);
    for (let k = 0; k < 9; k++) {
        positions[k * 2] = 0;
        positions[k * 2 + 1] = -20 + Math.min(Math.max(k - 1, 0), 4) * 0.5715;
    }
    const plan = planMarcher({
        manifest,
        heightClass: 1,
        positions,
        heading: 0,
        bpm: new Float64Array(8).fill(120),
    });
    const rows: Record<
        string,
        { row: number; frames: number; counts: number }
    > = { attention: { row: 0, frames: 60, counts: 2 } };
    let r = 1;
    for (const e of plan.events) {
        rows[e.clip] ??= { row: r++, frames: 60, counts: 2 };
        if (e.clip2) rows[e.clip2] ??= { row: r++, frames: 60, counts: 2 };
    }
    rows[PODIUM_CLIP] = { row: r++, frames: 60, counts: 2 };
    function motion(podium = [PODIUM_CLIP], bakeRows = rows) {
        const writes: { slot: number; clip: MarcherClip }[] = [];
        const bodies = {
            bake: { rows: bakeRows },
            setClip(slot: number, clip: MarcherClip) {
                writes.push({ slot, clip });
            },
        } as unknown as MarcherBodies;
        const m = new MarcherMotion(
            [plan],
            manifest,
            bodies,
            [],
            ["attention"],
            [],
            podium,
        );
        return {
            m,
            writes,
            xz: new Float32Array([0, -20]),
            placed: Uint8Array.from([1]),
            headings: new Float32Array([0.5]),
        };
    }
    const ON = Uint8Array.from([1]);
    const OFF = Uint8Array.from([0]);
    const loop = plan.events.find((e) => e.kind === "loop")!;

    it("ships the podium stance for every height class", () => {
        for (const h of manifest.heights)
            expect(
                manifest.clips.some(
                    (c) => c.base === PODIUM_CLIP && c.height === h,
                ),
            ).toBe(true);
    });

    it("holds second position, still, mid-move, with its place and heading from the plan", () => {
        const { m, writes, xz, placed, headings } = motion();
        m.update(2.5, xz, placed, headings, undefined, ON);
        expect(writes).toHaveLength(1);
        expect(writes[0].clip.row).toBe(rows[PODIUM_CLIP]);
        expect(writes[0].clip.row2).toBeNull();
        expect(writes[0].clip.legYaw).toBe(0);
        // placed and turned as the plan has it, for the podium stand to take over
        const off = motion();
        off.m.update(2.5, off.xz, off.placed, off.headings);
        expect([...xz]).toEqual([...off.xz]);
        expect(headings[0]).toBe(off.headings[0]);
        // once, while it stays on the podium
        m.update(2.75, xz, placed, headings, undefined, ON);
        expect(writes).toHaveLength(1);
    });

    it("marches its step again once it steps off", () => {
        const { m, writes, xz, placed } = motion();
        m.update(2.5, xz, placed, undefined, undefined, ON);
        m.update(2.5, xz, placed, undefined, undefined, OFF);
        expect(writes.map((w) => w.clip.row)).toEqual([
            rows[PODIUM_CLIP],
            rows[loop.clip],
        ]);
    });

    it("holds second position while paused, and attention off the podium", () => {
        const { m, writes } = motion();
        m.updateClosed(2.5, undefined, undefined, ON);
        m.updateClosed(2.75, undefined, undefined, ON);
        expect(writes.map((w) => w.clip.row)).toEqual([rows[PODIUM_CLIP]]);
        m.updateClosed(2.75, undefined, undefined, OFF);
        expect(writes.map((w) => w.clip.row)).toEqual([
            rows[PODIUM_CLIP],
            rows["attention"],
        ]);
    });

    it("stands at attention while second position isn't baked, then takes it once it is", () => {
        const partial = { ...rows };
        delete partial[PODIUM_CLIP];
        const { m, writes, xz, placed } = motion([PODIUM_CLIP], partial);
        m.update(2.5, xz, placed, undefined, undefined, ON);
        m.update(2.75, xz, placed, undefined, undefined, ON);
        expect(writes.map((w) => w.clip.row)).toEqual([rows["attention"]]);
        partial[PODIUM_CLIP] = rows[PODIUM_CLIP];
        m.update(3, xz, placed, undefined, undefined, ON);
        expect(writes.map((w) => w.clip.row)).toEqual([
            rows["attention"],
            rows[PODIUM_CLIP],
        ]);
    });

    it("stays on its plan when neither second position nor attention is baked", () => {
        const { m, writes, xz, placed } = motion(["not-baked"], {
            [loop.clip]: rows[loop.clip],
        });
        m.update(2.5, xz, placed, undefined, undefined, ON);
        expect(writes.map((w) => w.clip.row)).toEqual([rows[loop.clip]]);
    });
});

describe("eyes front", () => {
    function motion(eyesFront: boolean[]) {
        const yaws: [number, number][] = [];
        const bodies = {
            bake: { rows: {} },
            setHeadYaw(slot: number, yaw: number) {
                yaws.push([slot, yaw]);
            },
        } as unknown as MarcherBodies;
        const plans = eyesFront.map(() => null);
        const m = new MarcherMotion(
            plans,
            manifest,
            bodies,
            [],
            [],
            [],
            [],
            eyesFront,
        );
        return { m, yaws };
    }

    it("turns only eyes-front heads, from where each finally faces", () => {
        const { m, yaws } = motion([true, false, true]);
        m.writeHeads(
            Float32Array.from([Math.PI / 2, Math.PI / 2, -Math.PI / 2]),
        );
        expect(yaws.map(([slot]) => slot)).toEqual([0, 2]);
        expect(yaws[0][1]).toBeCloseTo((-70 * Math.PI) / 180, 6);
        expect(yaws[1][1]).toBeCloseTo((70 * Math.PI) / 180, 6);
        // facing the back: head on the chest
        yaws.length = 0;
        m.writeHeads(Float32Array.from([Math.PI, 0, Math.PI]));
        expect(yaws[0][1]).toBeCloseTo(0, 6);
    });

    it("leaves a pit player looking at their instrument", () => {
        const { m, yaws } = motion([true, true]);
        m.writeHeads(
            Float32Array.from([Math.PI / 2, Math.PI / 2]),
            Int32Array.from([3, -1]),
        );
        expect(yaws[0]).toEqual([0, 0]);
        expect(yaws[1][1]).toBeCloseTo((-70 * Math.PI) / 180, 6);
    });
});

describe("changesSettled (fork #1666, #1682)", () => {
    it("waits for the plans", () => {
        expect(changesSettled(null, true)).toBe(false);
    });
    it("settles once planned, whatever is built: each export frame builds its own", () => {
        expect(changesSettled({ needsTurns: false }, false)).toBe(true);
    });
    it("waits for the turns pack the plans need", () => {
        expect(changesSettled({ needsTurns: true }, false)).toBe(false);
        expect(changesSettled({ needsTurns: true }, true)).toBe(true);
    });
});

describe("playing a built direction change (fork #1682)", () => {
    // the corner of "playing a crossfade": 4 counts of 12-to-5 forward, then sliding
    const step = 4.572 / 12;
    const positions = new Float64Array(2 * 10);
    let x = 10;
    let z = -20;
    for (let k = 0; k < 10; k++) {
        positions[k * 2] = x;
        positions[k * 2 + 1] = z;
        if (k < 4) z += step;
        else if (k < 8) x -= step;
    }
    // a stand-in for the window's live changes: names one, its clip a straight step
    const planned: Manifest = {
        clips: [...(Array.isArray(manifest) ? manifest : manifest.clips)],
    };
    const plan = planMarcher({
        manifest: planned,
        heightClass: 1,
        heading: 0,
        positions,
        bpm: new Float64Array(9).fill(120),
        liveChange: (r) => {
            const name = `live_${r.a}__${r.b}`;
            const list = (planned as { clips: { name: string }[] }).clips;
            if (!list.some((c) => c.name === name))
                list.push({
                    name,
                    base: name,
                    loop: false,
                    step_m: 0,
                    root_x: Array.from({ length: 31 }, () => 0),
                    root_z: Array.from({ length: 31 }, (_, i) => i / 30),
                } as never);
            return { name, residual: [0, 0] };
        },
    });
    const site = plan.sites![0];

    function motion() {
        const rows: Record<
            string,
            { row: number; frames: number; counts: number }
        > = {};
        const add = (e: (typeof plan.events)[number]) => {
            const [a, b] = eventRows(e);
            rows[a] = { row: 0, frames: 60, counts: 2 };
            if (b) rows[b] = { row: 1, frames: 60, counts: 2 };
        };
        plan.events.forEach(add);
        site.live.slice(0, -1).forEach(add);
        const pool = new Set<string>();
        let version = 0;
        const bodies = {
            bake: { rows },
            setClip() {},
        } as unknown as MarcherBodies;
        const m = new MarcherMotion(
            [plan],
            planned,
            bodies,
            [],
            [],
            [],
            [],
            [],
            [],
            {
                index: new LiveSiteIndex([plan]),
                has: (row) => pool.has(row),
                version: () => version,
                failed: () => false,
            },
        );
        const build = () => {
            pool.add(site.row);
            rows[site.row] = { row: 2, frames: 30, counts: 1 };
            version++;
        };
        const drop = () => {
            pool.delete(site.row);
            delete rows[site.row];
            version++;
        };
        const xz = new Float32Array(2);
        const placed = Uint8Array.from([1]);
        // at plan count `c`, playing unless `paused`
        const at = (c: number, paused = false) =>
            m.update(
                c - STEP_AHEAD,
                xz,
                placed,
                undefined,
                undefined,
                undefined,
                paused,
            );
        // plays on from `a` to `b`, a frame a quarter count
        const walk = (a: number, b: number) => {
            for (let c = a; c <= b + 1e-9; c += 0.25) at(c);
        };
        const playsChange = () =>
            m.planOf(0)!.events.some((e) => e.clip === site.clip);
        return { m, build, drop, at, walk, playsChange };
    }

    it("plays the change once it's built, ahead of the performer", () => {
        const { build, at, playsChange } = motion();
        at(site.from - 3);
        expect(playsChange()).toBe(false);
        build();
        at(site.from - 2.9);
        expect(playsChange()).toBe(true);
    });

    it("keeps the swap to its end when the change comes in as the performer reaches it", () => {
        const { build, at, playsChange } = motion();
        at(site.from - 1.5);
        at(site.from - 1);
        build();
        // the count before it, in it, and the count after: never partway through
        for (let c = site.from - 0.75; c < site.to + 1; c += 0.25) {
            at(c);
            expect(playsChange()).toBe(false);
        }
        at(site.to + 1);
        expect(playsChange()).toBe(true);
    });

    it("switches at once when paused or after a jump", () => {
        const paused = motion();
        paused.at(site.from + 0.2);
        paused.build();
        paused.at(site.from + 0.2, true);
        expect(paused.playsChange()).toBe(true);

        const jumped = motion();
        jumped.at(site.from - 3);
        jumped.at(site.from - 2.9);
        jumped.build();
        jumped.at(site.from + 0.5);
        expect(jumped.playsChange()).toBe(true);
    });

    it("won't let go of a change a performer is in, playing on", () => {
        const { m, build, drop, at, walk, playsChange } = motion();
        at(site.from - 3);
        build();
        walk(site.from - 2.75, site.from - 2);
        expect(playsChange()).toBe(true);
        // far from it: let go, the swap plays
        expect(m.release(site.row)).toBe(true);
        drop();
        at(site.from - 1.9);
        expect(playsChange()).toBe(false);
        build();
        walk(site.from - 1.75, site.from + 0.25);
        expect(playsChange()).toBe(true);
        expect(m.release(site.row)).toBe(false);
    });

    it("won't let go of a change a performer is in while paused there, so playing on keeps it", () => {
        const { m, build, at, walk, playsChange } = motion();
        at(site.from - 3);
        build();
        walk(site.from - 2.75, site.from + 0.25);
        // paused partway through the change, then played on
        at(site.from + 0.2, true);
        expect(m.release(site.row, site.from + 0.2)).toBe(false);
        at(site.from + 0.25);
        expect(playsChange()).toBe(true);
    });

    it("won't let go of a change the playhead has reached since the last frame", () => {
        const { m, build, at, walk } = motion();
        at(site.from - 3);
        build();
        walk(site.from - 2.75, site.from - 2.5);
        // the last frame was far from it, but the playhead is at it now
        expect(m.release(site.row, site.from)).toBe(false);
        expect(m.release(site.row, site.from - 2.5)).toBe(true);
    });

    it("switches anywhere once unlocked, as an export's first frame does", () => {
        const { m, build, at, playsChange } = motion();
        at(site.from - 1.5);
        at(site.from - 1);
        build();
        at(site.from - 0.75);
        expect(playsChange()).toBe(false);
        m.unlock();
        at(site.from - 0.5);
        expect(playsChange()).toBe(true);
    });

    it("counts the changes performers start built, and as the swap", () => {
        const late = motion();
        late.walk(site.from - 1, site.from + 0.25);
        expect(late.m.stats).toEqual({ built: 0, snapped: 1, failed: 0 });
        const ready = motion();
        ready.build();
        ready.walk(site.from - 3, site.from + 0.25);
        expect(ready.m.stats).toEqual({ built: 1, snapped: 0, failed: 0 });
    });
});

describe("a guard's body work", () => {
    // holds for counts 0-4, marches 4-12, holds; tosses released on 2, 8 and 14 of a longer hold
    const events = [2, 8].map((release) => ({
        from: release - 1.5,
        to: release + 2,
        state: "up" as const,
        fromState: "up" as const,
        work: { move: "rifle.toss", release, length: 2, nudge: 0, turns: 4 },
    }));
    const planned = (dy: number) =>
        planShow(
            [1],
            show([track(800, 500, dy)]),
            [1],
            clock,
            fp,
            manifest,
            null,
        ).plans[0]!;

    function motion(
        dy: number,
        family: HoldFamily = "rifle",
        played: readonly HornEvent[] = events,
    ) {
        const plan = planned(dy);
        const rows: Record<
            string,
            { row: number; frames: number; counts: number }
        > = { attention: { row: 0, frames: 30, counts: 1 } };
        for (const e of plan.events)
            for (const r of eventRows(e))
                if (r) rows[r] ??= { row: 100, frames: 60, counts: 2 };
        rows[BODY_WORK_CLIP] = { row: 500, frames: 30, counts: 1 };
        rows[SWAY_CLIP] = { row: 600, frames: 30, counts: 1 };
        let clip: MarcherClip | null = null;
        const m = new MarcherMotion(
            [plan],
            manifest,
            {
                bake: { rows },
                setClip: (_: number, c: MarcherClip) => (clip = c),
                setHorn() {},
            } as unknown as MarcherBodies,
            [{ family, events: played }],
            ["attention"],
            [],
            [],
            [],
            [],
            null,
            {
                plans: [planLowerBody(played, family, (c) => c * 0.5)],
                rows: {
                    [BODY_WORK_CLIP]: [BODY_WORK_CLIP],
                    [SWAY_CLIP]: [SWAY_CLIP],
                },
            },
        );
        const at = (count: number, closed = false) => {
            if (closed) m.updateClosed(count);
            else m.update(count, new Float32Array(2), Uint8Array.from([1]));
            return clip as unknown as MarcherClip;
        };
        return { m, at, rows };
    }

    it("bends the knees of a performer who stands, and only for the toss", () => {
        const { m, at, rows } = motion(0);
        const down = at(1.4);
        expect(down.row).toBe(rows[BODY_WORK_CLIP]);
        expect(down.rate).toBe(0);
        expect(down.phase).toBeGreaterThan(0.6);
        // a silk that reads the past gets the same
        expect(m.feetPlayAt(0, 1.4)).toEqual(down);
        // back on the standing clip once the legs are done
        expect(at(6.45).row).toBe(rows.attention);
        // and paused, closed, the same knees
        expect(at(1.4, true)).toEqual(down);
        expect(at(6.45, true).row).toBe(rows.attention);
    });

    it("shifts the weight of a performer whose swing flag circles", () => {
        const circle = {
            from: 1,
            to: 10,
            state: "up" as const,
            fromState: "up" as const,
            work: { move: "swing.circle", release: 1, length: 8, nudge: 0 },
        };
        const { at, rows } = motion(0, "swingFlag", [circle]);
        const played = [3, 4, 5, 6].map((c) => at(c).row);
        expect(new Set(played)).toEqual(new Set([rows[SWAY_CLIP]]));
    });

    it("leaves the feet to the drill while the performer marches", () => {
        const { at, rows } = motion(90);
        for (let c = 4; c < 11; c += 0.125)
            expect(at(c).row).not.toBe(rows[BODY_WORK_CLIP]);
    });

    it("is standing in the drill's own step as it comes", () => {
        const { at, rows } = motion(90);
        // in the first toss's prep the legs are at work, and done as the plan steps off
        const phases: number[] = [];
        for (let c = 0; c < 4; c += 1 / 32) {
            const clip = at(c);
            if (clip.row === rows[BODY_WORK_CLIP]) phases.push(clip.phase);
        }
        expect(Math.max(...phases)).toBeGreaterThan(0.6);
        expect(phases.at(-1)).toBeCloseTo(0.5, 1);
        for (let i = 1; i < phases.length; i++)
            expect(Math.abs(phases[i] - phases[i - 1])).toBeLessThan(0.06);
    });

    it("kneels a performer with empty hands, playing, paused and to a silk", () => {
        const plan = planned(90);
        const base = {
            value: "builtin:posture.kneel",
            label: "",
            settings: {},
            cueId: 1,
        };
        const legs = planLowerBody([], null, (c) => c * 0.5, {
            segments: [
                { ...base, kind: "transition", from: 0, to: 1 },
                { ...base, kind: "lasting", from: 1, to: 16 },
            ],
            events: plan.events,
            lead: STEP_AHEAD,
        })!;
        const rows: Record<
            string,
            { row: number; frames: number; counts: number }
        > = { attention: { row: 0, frames: 30, counts: 1 } };
        for (const e of plan.events)
            for (const r of eventRows(e))
                if (r) rows[r] ??= { row: 100, frames: 60, counts: 2 };
        const low = legRowsOf(legs);
        low.forEach((r, i) => {
            rows[r] = { row: 500 + i, frames: 31, counts: 1 };
        });
        let clip: MarcherClip | null = null;
        const m = new MarcherMotion(
            [plan],
            manifest,
            {
                bake: { rows },
                setClip: (_: number, c: MarcherClip) => (clip = c),
                setHorn() {},
            } as unknown as MarcherBodies,
            [null],
            ["attention"],
            [],
            [],
            [],
            [],
            null,
            {
                plans: [legs],
                rows: Object.fromEntries(low.map((r) => [r, [r]])),
            },
        );
        const seen = new Set<number>();
        for (let c = 0; c < 15; c += 0.125) {
            m.update(c, new Float32Array(2), Uint8Array.from([1]));
            const played = clip as unknown as MarcherClip;
            const kneels = played.row.row >= 500;
            if (kneels) seen.add(played.row.row);
            // the silk's body is down exactly when the legs are
            expect(m.bodyPoseAt(0, c) !== null, `count ${c}`).toBe(kneels);
            if (!kneels) continue;
            // on a podium nobody's legs are in it, and off it they are again
            const on = Uint8Array.from([1]);
            m.update(c, new Float32Array(2), on, undefined, undefined, on);
            expect(m.bodyPoseAt(0, c)).toBeNull();
            m.update(c, new Float32Array(2), on);
            expect(clip).toEqual(played);
            expect(m.feetPlayAt(0, c)).toEqual(played);
            m.updateClosed(c);
            expect(clip).toEqual(played);
        }
        expect(seen.size).toBe(low.length);
        // marching from count 4 to 12, on their feet
        for (const c of [4, 6, 8, 10, 11.9])
            expect(m.bodyPoseAt(0, c), `count ${c}`).toBeNull();
    });

    it("leaves a performer on a podium in the podium's stance", () => {
        const { m, rows } = motion(0);
        const on = Uint8Array.from([1]);
        const set = (podium: Uint8Array) =>
            m.update(
                1.4,
                new Float32Array(2),
                on,
                undefined,
                undefined,
                podium,
            );
        set(on);
        // what a silk is told: whatever it plays now
        expect(m.feetPlayAt(0, 1.4)).toBeUndefined();
        set(Uint8Array.from([0]));
        expect(m.feetPlayAt(0, 1.4)!.row).toBe(rows[BODY_WORK_CLIP]);
    });

    it("holds the piece as standing on a podium, whatever posture a cue asks for", () => {
        const plan = planned(0);
        const still: HornEvent = {
            from: 0,
            to: 0,
            state: "up",
            fromState: null,
            body: "kneel0l",
        };
        const rows: Record<
            string,
            { row: number; frames: number; counts: number }
        > = { attention: { row: 0, frames: 30, counts: 1 } };
        for (const e of plan.events)
            for (const r of eventRows(e))
                if (r) rows[r] ??= { row: 100, frames: 60, counts: 2 };
        const [plain, low] = hornRowsOf([still], "flag");
        rows[plain] = { row: 700, frames: 1, counts: 1 };
        rows[low] = { row: 701, frames: 1, counts: 1 };
        const played: number[] = [];
        const m = new MarcherMotion(
            [plan],
            manifest,
            {
                bake: { rows },
                setClip() {},
                setHorn: (_: number, p: { row: number }) => played.push(p.row),
            } as unknown as MarcherBodies,
            [{ family: "flag", events: [still] }],
            ["attention"],
        );
        const on = Uint8Array.from([1]);
        const set = (podium?: Uint8Array) =>
            m.update(1, new Float32Array(2), on, undefined, undefined, podium);
        set();
        set(on);
        expect(m.heldPlayAt(0, 1)!.row).toBe(700);
        set(on);
        set();
        expect(played).toEqual([701, 700, 701]);
    });
});
