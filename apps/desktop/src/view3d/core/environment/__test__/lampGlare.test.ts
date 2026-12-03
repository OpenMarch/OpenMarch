// cspell:ignore tonemapping
import { beforeAll, describe, expect, it } from "vitest";
import { ShaderChunk, type Vector3Tuple } from "three";
import {
    atBase,
    buildLampGlare,
    createSharedMaterials,
    GLARE,
    glareFacing,
    glareGain,
    lightingValues,
    lightPole,
    NIGHT_BLOOM,
    setTexturePainting,
} from "..";

beforeAll(() => setTexturePainting(false));

describe("glareFacing", () => {
    const aim: Vector3Tuple = [0, -0.3, 1];

    it("is brightest down the beam and falls off around it", () => {
        const on = glareFacing(aim, aim);
        expect(on.seen).toBe(1);
        expect(on.beam).toBeCloseTo(1);
        const off = glareFacing(aim, [0.5, -0.3, 1]);
        expect(off.beam).toBeLessThan(on.beam);
        expect(off.beam).toBeGreaterThan(0);
        // Half the beam's width off the aim: about 78% of the peak.
        const angle = GLARE.beam / 2;
        const half = glareFacing(
            [0, 0, 1],
            [Math.sin(angle), 0, Math.cos(angle)],
        );
        expect(half.beam).toBeCloseTo(Math.exp(-0.25));
    });

    it("shows nothing from behind or side on", () => {
        expect(glareFacing(aim, [0, 0.3, -1]).seen).toBe(0);
        expect(glareFacing([0, 0, 1], [1, 0, 0]).seen).toBe(0);
    });

    it("doesn't care how long the vectors are", () => {
        const a = glareFacing(aim, [0.2, 0.1, 1]);
        const b = glareFacing([0, -3, 10], [20, 10, 100]);
        expect(b.seen).toBeCloseTo(a.seen);
        expect(b.beam).toBeCloseTo(a.beam);
    });
});

describe("glareGain", () => {
    const sprite = {
        position: [0, 30, 0] as Vector3Tuple,
        aim: [0, -0.5, 1] as Vector3Tuple,
        power: 1,
    };

    it("burns far over the bloom threshold down the beam, off by day", () => {
        const down = glareGain(sprite, [0, -20, 100], 1);
        expect(down).toBeGreaterThan(NIGHT_BLOOM.threshold * 4);
        expect(glareGain(sprite, [0, -20, 100], 0)).toBe(0);
        // Behind the head: nothing.
        expect(glareGain(sprite, [0, 30, -100], 1)).toBe(0);
    });

    it("scales with the level and the head's power", () => {
        const full = glareGain(sprite, [30, 0, 60], 1);
        expect(glareGain(sprite, [30, 0, 60], 0.6)).toBeCloseTo(full * 0.6);
        expect(glareGain({ ...sprite, power: 2 }, [30, 0, 60], 1)).toBeCloseTo(
            full * 2,
        );
    });
});

describe("buildLampGlare", () => {
    it("is one hidden draw call until the lamps come on", () => {
        const glare = buildLampGlare(
            [
                { position: [0, 30, 0], aim: [0, -0.5, 1], size: 1, power: 1 },
                { position: [10, 30, 0], aim: [0, -0.5, 1], size: 1, power: 1 },
            ],
            { halo: false },
        );
        expect(glare.mesh.geometry.instanceCount).toBe(2);
        expect(glare.mesh.visible).toBe(false);
        expect(glare.mesh.material.transparent).toBe(true);
        expect(glare.mesh.material.depthWrite).toBe(false);
        glare.setLevel(1);
        expect(glare.mesh.visible).toBe(true);
        glare.setLevel(0);
        expect(glare.mesh.visible).toBe(false);
        glare.dispose();
    });

    it("never shows with no sprites", () => {
        const glare = buildLampGlare([], { halo: true });
        glare.setLevel(1);
        expect(glare.mesh.visible).toBe(false);
        glare.dispose();
    });

    it("uses chunks three still has", () => {
        expect(ShaderChunk.tonemapping_fragment).toBeTruthy();
        expect(ShaderChunk.colorspace_fragment).toBeTruthy();
    });
});

describe("lightPole lamp and glare", () => {
    it("aims both at the target, and moves with the base", () => {
        const shared = createSharedMaterials();
        const pole = lightPole(27, [-40, 0, -20], shared);
        expect(pole.lamp.target).toEqual([-40, 0, -20]);
        const [ax, ay, az] = pole.glare.aim;
        expect(Math.hypot(ax, ay, az)).toBeCloseTo(1);
        expect(ay).toBeLessThan(0);
        expect(ax).toBeLessThan(0);
        expect(az).toBeLessThan(0);
        const moved = atBase(pole.lamp, [100, 0, 50]);
        expect(moved.target).toEqual([60, 0, 30]);
        expect(moved.position[0]).toBeCloseTo(100);
        expect(atBase(pole.glare, [100, 0, 50]).aim).toEqual(pole.glare.aim);
        pole.dispose();
        shared.dispose();
    });
});

describe("night bloom", () => {
    it("is on the shared night only, with a threshold whites never reach", () => {
        const night = lightingValues("night");
        expect(night.bloom).toBe(NIGHT_BLOOM);
        // White albedo under the brightest lit field is about 1.2 before
        // exposure; the threshold is after it.
        expect(NIGHT_BLOOM.threshold).toBeGreaterThan(
            1.2 * night.exposure * 1.4,
        );
        expect(NIGHT_BLOOM.ghost).toBe(0);
        for (const preset of ["day", "dusk", "house", "show"] as const)
            expect(lightingValues(preset).bloom).toBeUndefined();
    });
});
