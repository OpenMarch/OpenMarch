import { describe, expect, it } from "vitest";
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
    bandMovingCounts,
    compileWindowCues,
    MarcherMotion,
    planShow,
    STEP_AHEAD,
} from "../marchers/marcherMotion";
import { CUE_LEAD } from "@/view3d/core/marchers/cueInputs";
import {
    hornEventAt,
    planHornChannel,
} from "@/view3d/core/marchers/hornChannel";
import { planMarcher } from "@/view3d/core/marchers/planner";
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

    it("ramps the blend weight and the leg turn over the fade window", () => {
        const { m, writes, xz, placed } = motion();
        const [y0, y1] = fade.legYaw as [number, number, number, number];
        // show counts: the plan runs STEP_AHEAD counts ahead of them
        const at = (planCount: number) => planCount - STEP_AHEAD;
        m.update(at(fade.fadeStart - 0.25), xz, placed); // before the window: the old loop as is
        m.update(at(fade.fadeStart + 0.25), xz, placed);
        m.update(at(fade.fadeStart + 0.5), xz, placed);
        m.update(at(fade.fadeEnd + 0.6), xz, placed); // the next event: the new loop alone
        const ws = writes.map((w) => w.clip.weight);
        expect(ws[0]).toBe(0);
        expect(writes[0].clip.legYaw).toBeCloseTo(y0, 9);
        expect(ws[1]).toBeCloseTo(0.103515625, 9); // smootherstep(0.25)
        expect(ws[2]).toBeCloseTo(0.5, 9);
        expect(writes[2].clip.legYaw).toBeCloseTo((y0 + y1) / 2, 9);
        expect(writes[3].clip.weight).toBe(0);
        expect(writes.length).toBe(4);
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
            playing,
        );
        return {
            m,
            writes,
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
