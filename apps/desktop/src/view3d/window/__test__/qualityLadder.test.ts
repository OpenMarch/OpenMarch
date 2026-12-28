// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    CEILING_S,
    FALLBACK_AFTER_S,
    LADDER,
    LEARN_AFTER_S,
    MAX_COUNTED_FRAME_S,
    MIN_CHANGE_GAP_S,
    PANIC_AFTER_S,
    STEP_UP_AFTER_S,
    createLadderState,
    fallbackStep,
    isBlocked,
    ladderLogMessage,
    rungOfTier,
    stepLadder,
    targetFpsFor,
    type LadderEvent,
    type LadderOptions,
    type LadderState,
} from "../qualityLadder";

const HIGH = rungOfTier("high");
const MEDIUM = rungOfTier("medium");
const LOW = rungOfTier("low");

interface Fired {
    at: number;
    event: LadderEvent;
}

/**
 * Feeds `seconds` worth of frames at `fps`.
 *
 * @returns each event, with the elapsed time (s) of the frame that fired it
 */
function run(
    state: LadderState,
    fps: number,
    seconds: number,
    options?: LadderOptions,
): Fired[] {
    const fired: Fired[] = [];
    const dt = 1 / fps;
    const frames = Math.round(seconds * fps);
    for (let i = 1; i <= frames; i++) {
        const event = stepLadder(state, dt, options);
        if (event) fired.push({ at: i * dt, event });
    }
    return fired;
}

const steps = (fired: Fired[]) =>
    fired.filter(
        (f): f is Fired & { event: { kind: "down" | "up" } } =>
            f.event.kind !== "learn",
    );

describe("the ladder", () => {
    it("is the brief's seven rungs, high to low", () => {
        expect(LADDER.map((r) => `${r.tier}@${r.scale}`)).toEqual([
            "high@1",
            "high@0.75",
            "medium@1",
            "medium@0.75",
            "low@1",
            "low@0.75",
            "low@0.5",
        ]);
        expect([HIGH, MEDIUM, LOW]).toEqual([0, 2, 4]);
    });
});

describe("stepping down", () => {
    it("never steps at 60 fps or at exactly 30", () => {
        for (const fps of [60, 30]) {
            const state = createLadderState(HIGH);
            expect(steps(run(state, fps, 60))).toEqual([]);
            expect(state.rung).toBe(HIGH);
        }
    });

    it("steps one rung down 3 s into a run below 30 fps", () => {
        const state = createLadderState(HIGH);
        const fired = steps(run(state, 20, 3.4));
        expect(fired).toHaveLength(1);
        expect(fired[0].at).toBeGreaterThanOrEqual(FALLBACK_AFTER_S - 1e-6);
        expect(fired[0].at).toBeLessThan(FALLBACK_AFTER_S + 0.6);
        expect(fired[0].event).toMatchObject({
            kind: "down",
            from: HIGH,
            to: HIGH + 1,
            reason: "slow",
        });
        expect(state.rung).toBe(HIGH + 1);
    });

    it("steps after 1.5 s below 15 fps", () => {
        const state = createLadderState(MEDIUM);
        const fired = steps(run(state, 10, 2));
        expect(fired).toHaveLength(1);
        expect(fired[0].at).toBeGreaterThanOrEqual(PANIC_AFTER_S - 1e-6);
        expect(fired[0].at).toBeLessThan(PANIC_AFTER_S + 0.6);
        expect(fired[0].event).toMatchObject({ reason: "verySlow" });
    });

    it("does not step before 3 seconds", () => {
        const state = createLadderState(HIGH);
        expect(steps(run(state, 20, 2.4))).toEqual([]);
    });

    it("needs the 3 seconds to be consecutive", () => {
        const state = createLadderState(HIGH);
        // 2 s slow, 1 s fast, 2 s slow: never 3 s in a row.
        expect(steps(run(state, 20, 2))).toEqual([]);
        expect(steps(run(state, 60, 1))).toEqual([]);
        expect(steps(run(state, 20, 2))).toEqual([]);
        // Another slow second makes three in a row.
        expect(steps(run(state, 20, 1.5))).toHaveLength(1);
    });

    it("ignores a single slow frame among fast ones", () => {
        const state = createLadderState(HIGH);
        for (let s = 0; s < 20; s++) {
            stepLadder(state, 0.2);
            expect(steps(run(state, 60, 1))).toEqual([]);
        }
        expect(state.rung).toBe(HIGH);
    });

    it("treats a long gap as a pause, not as slowness", () => {
        const state = createLadderState(HIGH);
        expect(steps(run(state, 20, 2))).toEqual([]);
        expect(stepLadder(state, MAX_COUNTED_FRAME_S + 4)).toBeNull();
        // The slow time before the pause no longer counts.
        expect(steps(run(state, 20, 2))).toEqual([]);
        expect(state.rung).toBe(HIGH);
    });

    it("ignores zero, negative and NaN frame times", () => {
        const state = createLadderState(HIGH);
        for (const dt of [0, -1, Number.NaN]) {
            expect(stepLadder(state, dt)).toBeNull();
        }
        expect(state.sampleFrames).toBe(0);
        expect(state.clock).toBe(0);
    });

    it("keeps going down while it stays slow, to the bottom", () => {
        const state = createLadderState(HIGH);
        const fired = steps(run(state, 5, 30));
        expect(fired.map((f) => f.event.to)).toEqual([1, 2, 3, 4, 5, 6]);
        // Down after down waits only for the step-down timer.
        for (let i = 1; i < fired.length; i++)
            expect(fired[i].at - fired[i - 1].at).toBeLessThan(
                PANIC_AFTER_S + 0.6,
            );
        expect(state.rung).toBe(LADDER.length - 1);
        expect(steps(run(state, 5, 30))).toEqual([]);
    });

    it("lightens heavy models first, and measures again", () => {
        const state = createLadderState(HIGH);
        let asked = 0;
        const options: LadderOptions = {
            beforeStepDown: () => ++asked === 1,
        };
        expect(steps(run(state, 20, 3.4, options))).toEqual([]);
        expect(asked).toBe(1);
        expect(state.rung).toBe(HIGH);
        // Still slow: now the quality goes down.
        expect(steps(run(state, 20, 3.4, options))).toHaveLength(1);
        expect(state.rung).toBe(HIGH + 1);
    });
});

describe("stepping up", () => {
    it("steps up after 20 s above the target minus 5 fps", () => {
        const state = createLadderState(MEDIUM);
        const fired = steps(run(state, 58, 25));
        expect(fired).toHaveLength(1);
        expect(fired[0].at).toBeGreaterThanOrEqual(STEP_UP_AFTER_S - 1e-6);
        expect(fired[0].at).toBeLessThan(STEP_UP_AFTER_S + 0.6);
        expect(fired[0].event).toMatchObject({
            kind: "up",
            from: MEDIUM,
            to: MEDIUM - 1,
            reason: "fast",
        });
    });

    it("never steps up at 50 fps, or above the top rung", () => {
        const slowish = createLadderState(MEDIUM);
        expect(steps(run(slowish, 50, 60))).toEqual([]);
        const top = createLadderState(HIGH);
        expect(steps(run(top, 60, 60))).toEqual([]);
    });

    it("never steps up on software WebGL", () => {
        const state = createLadderState(LOW, { canStepUp: false });
        expect(steps(run(state, 60, 60))).toEqual([]);
        expect(steps(run(state, 5, 3))).toHaveLength(1);
    });

    it("waits 10 s after a change", () => {
        const state = createLadderState(HIGH);
        expect(steps(run(state, 20, 3.4))).toHaveLength(1);
        // Fast at once: up needs 20 s anyway, and the 10 s gap is inside it.
        const fired = steps(run(state, 60, 21));
        expect(fired).toEqual([]);
        // The rung stepped down from is under the ceiling.
        expect(isBlocked(state, HIGH)).toBe(true);
    });

    it("a step down right after a step up waits the 10 s gap", () => {
        const state = createLadderState(MEDIUM);
        expect(steps(run(state, 60, 20.4))).toHaveLength(1);
        expect(state.rung).toBe(MEDIUM - 1);
        // Slow at once on the new rung: not before 10 s since the change.
        const fired = steps(run(state, 20, 12));
        expect(fired).toHaveLength(1);
        expect(fired[0].at).toBeGreaterThanOrEqual(MIN_CHANGE_GAP_S - 1e-6);
        expect(state.rung).toBe(MEDIUM);
    });
});

describe("the ceiling", () => {
    it("blocks the rung stepped down from for 120 s", () => {
        const state = createLadderState(HIGH);
        expect(steps(run(state, 20, 3.4))).toHaveLength(1);
        expect(state.rung).toBe(1);
        // Fast for 100 s: blocked, no step up to High@1.0.
        expect(steps(run(state, 60, 100))).toEqual([]);
        expect(state.rung).toBe(1);
        // Past 120 s from the step down, the next 20 s fast window steps up.
        const fired = steps(run(state, 60, 30));
        expect(fired).toHaveLength(1);
        expect(fired[0].event.to).toBe(HIGH);
        expect(state.clock).toBeGreaterThanOrEqual(CEILING_S);
    });

    it("blocks it for the session after a second step down from it", () => {
        const state = createLadderState(HIGH);
        expect(steps(run(state, 20, 3.4))).toHaveLength(1);
        expect(steps(run(state, 60, 130))).toHaveLength(1);
        expect(state.rung).toBe(HIGH);
        // Slow again on High@1.0: the second step down from it.
        let t = 0;
        while (state.rung === HIGH && t < 20) {
            run(state, 20, 0.5);
            t += 0.5;
        }
        expect(state.rung).toBe(1);
        expect(state.blockedUntil.get(HIGH)).toBe(Infinity);
        // An hour of fast frames never goes back.
        expect(steps(run(state, 60, 3600))).toEqual([]);
        expect(state.rung).toBe(1);
    });

    it("bounds flicker to one round trip per two minutes", () => {
        // A machine on the edge: High@1.0 is slow, High@0.75 fast.
        const state = createLadderState(HIGH);
        let changes = 0;
        for (let t = 0; t < 600; t += 0.5) {
            const fps = state.rung === HIGH ? 25 : 60;
            changes += steps(run(state, fps, 0.5)).length;
        }
        // Down, up after the ceiling, down again (permanent), and no more.
        expect(changes).toBe(3);
        expect(state.rung).toBe(1);
    });
});

describe("a scene built for Low", () => {
    const events = (state: ReturnType<typeof createLadderState>, s: number) =>
        run(state, 60, s).map((f) => f.event);

    it("never steps past its build, and saves the rung above for the next window", () => {
        const state = createLadderState(LOW, { topRung: LOW });
        expect(events(state, 200)).toEqual([{ kind: "learn", rung: LOW - 1 }]);
        expect(state.rung).toBe(LOW);
    });

    it("still climbs back up to Low", () => {
        const state = createLadderState(LOW + 1, { topRung: LOW });
        expect(events(state, 25)).toMatchObject([{ kind: "up", to: LOW }]);
    });

    it("saves where it settles when it turns out slow after all", () => {
        const state = createLadderState(LOW, { topRung: LOW });
        events(state, 25);
        run(state, 20, 4);
        expect(state.rung).toBe(LOW + 1);
        expect(run(state, 40, 70).map((f) => f.event)).toEqual([
            { kind: "learn", rung: LOW + 1 },
        ]);
    });
});

describe("slower displays", () => {
    it("aims for the display's refresh rate, at most 60", () => {
        expect([24, 30, 50].map(targetFpsFor)).toEqual([24, 30, 50]);
        expect([59, 60, 75, 120, 144].map(targetFpsFor)).toEqual(
            Array(5).fill(60),
        );
        // unknown, or "the hardware's default"
        expect([null, 0, 1].map(targetFpsFor)).toEqual([60, 60, 60]);
    });

    it("steps up on a 50 Hz display at its full rate, not below it", () => {
        const options = { targetFps: targetFpsFor(50) };
        const full = steps(run(createLadderState(MEDIUM), 50, 25, options));
        expect(full).toHaveLength(1);
        expect(full[0].event).toMatchObject({ kind: "up", to: MEDIUM - 1 });
        const below = createLadderState(MEDIUM);
        expect(steps(run(below, 44, 60, options))).toEqual([]);
    });

    it("doesn't take a 30 Hz display's full rate for slowness", () => {
        const options = { targetFps: targetFpsFor(30) };
        const full = steps(run(createLadderState(MEDIUM), 29.9, 25, options));
        expect(full.map((f) => f.event.kind)).toEqual(["up"]);
        const slow = steps(run(createLadderState(MEDIUM), 20, 4, options));
        expect(slow.map((f) => f.event.kind)).toEqual(["down"]);
    });
});

describe("learning the rung", () => {
    it("saves the rung after 60 s without a change, once", () => {
        const state = createLadderState(MEDIUM);
        // 50 fps: neither slow nor fast enough to step.
        const fired = run(state, 50, 200);
        const learned = fired.filter((f) => f.event.kind === "learn");
        expect(learned).toHaveLength(1);
        expect(learned[0].at).toBeGreaterThanOrEqual(LEARN_AFTER_S - 1e-6);
        expect(learned[0].at).toBeLessThan(LEARN_AFTER_S + 0.6);
        expect(learned[0].event).toEqual({ kind: "learn", rung: MEDIUM });
    });

    it("waits 60 s again after a change", () => {
        const state = createLadderState(HIGH);
        const fired = [...run(state, 20, 3.4), ...run(state, 50, 70)];
        const learned = fired.filter((f) => f.event.kind === "learn");
        expect(learned).toEqual([
            expect.objectContaining({ event: { kind: "learn", rung: 1 } }),
        ]);
    });

    it("counts no time while nothing draws", () => {
        const state = createLadderState(MEDIUM);
        run(state, 50, 40);
        // A minute paused: one long frame, which only restarts sampling.
        expect(stepLadder(state, 60)).toBeNull();
        expect(state.clock).toBeLessThan(41);
        expect(
            run(state, 50, 10).filter((f) => f.event.kind === "learn"),
        ).toEqual([]);
    });
});

describe("log lines", () => {
    it("says what it saw and where it went", () => {
        expect(
            ladderLogMessage({
                kind: "down",
                from: 0,
                to: 1,
                reason: "slow",
                fps: 22,
            }),
        ).toBe("3D View: below 30 fps for 3 s; High 100% -> High 75%.");
        expect(
            ladderLogMessage({
                kind: "down",
                from: 3,
                to: 4,
                reason: "verySlow",
                fps: 9,
            }),
        ).toBe(
            "3D View: below 15 fps for 1.5 s; Medium 75% -> Low 100% (no sun shadows).",
        );
        expect(
            ladderLogMessage({
                kind: "up",
                from: 2,
                to: 1,
                reason: "fast",
                fps: 60,
            }),
        ).toBe("3D View: above 55 fps for 20 s; Medium 100% -> High 75%.");
        const up = { kind: "up", from: 2, to: 1, reason: "fast" } as const;
        expect(ladderLogMessage({ ...up, fps: 50 }, 50)).toContain(
            "above 45 fps",
        );
    });
});

describe("the fallback's steps with heavy imported models (#1091)", () => {
    it("lightens heavy models first, then lowers the quality", () => {
        expect(
            fallbackStep({ hasHeavyModels: true, heavyModelsLightened: false }),
        ).toBe("lightenHeavyModels");
        expect(
            fallbackStep({ hasHeavyModels: true, heavyModelsLightened: true }),
        ).toBe("lowerQuality");
        expect(
            fallbackStep({
                hasHeavyModels: false,
                heavyModelsLightened: false,
            }),
        ).toBe("lowerQuality");
    });
});
