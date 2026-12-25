// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { BlobLight } from "@/view3d/core/environment";
import {
    BLOB_MAX_OPACITY,
    BLOB_Y,
    BlobShadows,
    CORE_OPACITY,
    LAMP_STREAK_MAX,
    STREAK_MAX_LAMP,
    STREAK_MIN,
    capStreaks,
    roundAlpha,
    streakAlpha,
    streakLength,
    writeBlobFrame,
} from "../marchers/blobShadows";

const AMBIENT: BlobLight = { kind: "ambient" };
const SUN: BlobLight = {
    kind: "sun",
    dx: 1,
    dz: 0,
    elevation: Math.PI / 4,
};
const POLES: BlobLight = {
    kind: "lamps",
    lamps: [
        { x: -60, y: 25, z: -40, weight: 1 },
        { x: 60, y: 25, z: -40, weight: 1 },
        { x: -60, y: 25, z: 40, weight: 1 },
        { x: 60, y: 25, z: 40, weight: 1 },
    ],
};

function frame(
    light: BlobLight,
    xz: number[],
    placed: number[],
    lift: number[] | null = null,
) {
    const n = placed.length;
    const matrices = new Float32Array(n * 5 * 16);
    const colors = new Float32Array(n * 5 * 3);
    const count = writeBlobFrame(
        light,
        n,
        Float32Array.from(xz),
        Uint8Array.from(placed),
        null,
        lift ? Float32Array.from(lift) : null,
        matrices,
        colors,
    );
    /** Instance `i`'s center, ground direction (along its length), length, width and opacity. */
    const at = (i: number) => {
        const o = i * 16;
        const width = Math.hypot(matrices[o], matrices[o + 2]);
        const length = Math.hypot(matrices[o + 8], matrices[o + 10]);
        return {
            x: matrices[o + 12],
            y: matrices[o + 13],
            z: matrices[o + 14],
            ax: length ? matrices[o + 8] / length : 0,
            az: length ? matrices[o + 10] / length : 0,
            width,
            length,
            alpha: colors[i * 3],
            tile: colors[i * 3 + 1],
            drawn: matrices[o + 15] === 1,
        };
    };
    return { count, at };
}

/** How much light gets through every blob over one spot: 1 - darkening. */
const through = (alphas: number[]) => alphas.reduce((t, a) => t * (1 - a), 1);

describe("blob shadows", () => {
    it("draws only the round blob at the feet without a direct light", () => {
        const { count, at } = frame(AMBIENT, [3, -4], [1]);
        expect(count).toBe(1);
        const core = at(0);
        expect(core).toMatchObject({ x: 3, z: -4, tile: 0, drawn: true });
        expect(core.y).toBeCloseTo(BLOB_Y, 6);
        expect(core.alpha).toBeCloseTo(CORE_OPACITY.ambient, 6);
    });

    it("draws only the round blob under the real sun shadow", () => {
        const { count, at } = frame({ kind: "contact" }, [3, -4], [1]);
        expect(count).toBe(1);
        expect(at(0).alpha).toBeCloseTo(CORE_OPACITY.contact, 6);
    });

    it("stretches one streak away from the sun, starting at the feet", () => {
        const { count, at } = frame(SUN, [0, 0], [1]);
        expect(count).toBe(2);
        const streak = at(1);
        expect(streak.tile).toBe(1);
        expect(streak.ax).toBeCloseTo(1, 6);
        expect(streak.az).toBeCloseTo(0, 6);
        // the sun at 45 degrees: a shadow as long as the performer is tall
        expect(streak.length).toBeCloseTo(1.75, 5);
        // its near end tucks just behind the feet
        expect(streak.x - streak.length / 2).toBeLessThan(0);
        expect(streak.x - streak.length / 2).toBeGreaterThan(-0.3);
    });

    it("never darkens a spot past the cap, whatever overlaps", () => {
        for (const light of [AMBIENT, SUN, POLES]) {
            const { count, at } = frame(light, [10, 5], [1]);
            const quads = Array.from({ length: count }, (_, i) => at(i));
            // every point within 3 m, on a 5 cm grid
            let darkest = 0;
            for (let gx = -3; gx <= 3; gx += 0.05)
                for (let gz = -3; gz <= 3; gz += 0.05) {
                    const light = quads.reduce((t, q) => {
                        const dx = 10 + gx - q.x;
                        const dz = 5 + gz - q.z;
                        // across and along the quad, -1..1 and 0..1
                        const u = (dx * q.az - dz * q.ax) / (q.width / 2);
                        const t2 = (dx * q.ax + dz * q.az) / q.length + 0.5;
                        const a =
                            q.tile === 0
                                ? roundAlpha(Math.hypot(u, (t2 - 0.5) * 2))
                                : streakAlpha(u, t2);
                        return t * (1 - q.alpha * a);
                    }, 1);
                    darkest = Math.max(darkest, 1 - light);
                }
            expect(darkest).toBeLessThanOrEqual(
                BLOB_MAX_OPACITY[light.kind] + 1e-3,
            );
            // only the lamps' crossing streaks may go past the day's cap
            if (light !== POLES) expect(darkest).toBeLessThan(0.452);
            // and it still grounds them
            expect(darkest).toBeGreaterThan(0.28);
        }
    });

    it("streaks away from each lamp at night, faint and bounded", () => {
        const { count, at } = frame(POLES, [10, 5], [1]);
        expect(count).toBe(5);
        for (let k = 0; k < 4; k++) {
            const streak = at(1 + k);
            const lamp = (POLES as Extract<BlobLight, { kind: "lamps" }>).lamps[
                k
            ];
            const away = Math.hypot(10 - lamp.x, 5 - lamp.z);
            expect(streak.ax).toBeCloseTo((10 - lamp.x) / away, 5);
            expect(streak.az).toBeCloseTo((5 - lamp.z) / away, 5);
            expect(streak.alpha).toBeGreaterThan(0);
            expect(streak.alpha).toBeLessThan(LAMP_STREAK_MAX + 1e-6);
            expect(streak.length).toBeGreaterThan(STREAK_MIN - 1e-5);
            expect(streak.length).toBeLessThan(STREAK_MAX_LAMP + 1e-5);
        }
        // the nearest pole throws the darkest streak
        const alphas = [1, 2, 3, 4].map((i) => at(i).alpha);
        expect(Math.max(...alphas)).toBe(at(4).alpha);
    });

    it("hides every blob of a performer who isn't drawn", () => {
        const { count, at } = frame(POLES, [0, 0, 5, 5], [0, 1]);
        expect(count).toBe(10);
        expect(at(0).drawn).toBe(false);
        // slot 0's streaks sit at 2..5, slot 1's at 6..9
        for (let i = 2; i < 6; i++) expect(at(i).drawn).toBe(false);
        expect(at(1).drawn).toBe(true);
        for (let i = 6; i < 10; i++) expect(at(i).drawn).toBe(true);
    });

    it("stands the blobs on a performer's platform", () => {
        const { at } = frame(SUN, [0, 0, 4, 0], [1, 1], [0.6, 0]);
        expect(at(0).y - at(1).y).toBeCloseTo(0.6, 6);
        // the streaks too (slot 0's at 2)
        expect(at(2).y - at(3).y).toBeCloseTo(0.6, 6);
    });

    it("caps streaks by one shared factor, where they meet at the feet", () => {
        const core = CORE_OPACITY.lamps;
        const max = BLOB_MAX_OPACITY.lamps;
        const alphas = Float32Array.from([0.6, 0.6, 0.6, 0.6]);
        capStreaks(core, alphas, Float32Array.from([1, 1, 1, 1]), 4, max);
        expect(new Set(alphas).size).toBe(1);
        expect(alphas[0]).toBeLessThan(0.6);
        // long streaks are faint at the feet: nothing to cap
        const parted = Float32Array.from([0.1]);
        capStreaks(core, parted, Float32Array.from([2]), 1, max);
        expect(parted[0]).toBeCloseTo(0.1, 6);
    });

    it("clamps a streak's length for a low sun or a light overhead", () => {
        expect(streakLength(0.01, 1, 1, 2.4)).toBe(2.4);
        expect(streakLength(1, 0, 1, 2.4)).toBe(STREAK_MIN);
        expect(streakLength(1, 1, 1, 2.4)).toBeCloseTo(1.75, 6);
    });

    it("paints blobs that fade to nothing at their edges", () => {
        expect(roundAlpha(0)).toBe(1);
        expect(roundAlpha(1)).toBe(0);
        expect(roundAlpha(0.5)).toBeGreaterThan(roundAlpha(0.8));
        expect(streakAlpha(0, 0)).toBe(0);
        expect(streakAlpha(0, 1)).toBe(0);
        expect(streakAlpha(1, 0.5)).toBe(0);
        // darkest near the feet, fading along
        expect(streakAlpha(0, 0.15)).toBeGreaterThan(streakAlpha(0, 0.5));
        expect(streakAlpha(0, 0.5)).toBeGreaterThan(streakAlpha(0, 0.9));
    });

    it("is one mesh drawn over the field, under the selection rings", () => {
        const blobs = new BlobShadows(3);
        blobs.setLight(POLES);
        blobs.writeFrame(
            new Float32Array(6),
            Uint8Array.from([1, 1, 1]),
            null,
            null,
        );
        expect(blobs.mesh.count).toBe(15);
        expect(blobs.mesh.renderOrder).toBeLessThan(1);
        const material = blobs.mesh.material as { depthWrite: boolean };
        expect(material.depthWrite).toBe(false);
        blobs.setLight(AMBIENT);
        blobs.writeFrame(
            new Float32Array(6),
            Uint8Array.from([1, 1, 1]),
            null,
            null,
        );
        expect(blobs.mesh.count).toBe(3);
        blobs.dispose();
    });
});
