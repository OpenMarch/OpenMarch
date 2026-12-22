// cspell:ignore roughnessmap
import { describe, expect, it } from "vitest";
import { MeshStandardMaterial, ShaderChunk, ShaderLib, Texture } from "three";
import type { FieldLamp } from "../../types";
import {
    applyLightPools,
    LIGHT_POOL_CHUNKS,
    lightPoolsOf,
    MAX_LIGHT_POOLS,
    patchLightPools,
    POOL_FLOOR,
    POOL_LIFT,
    poolLight,
} from "../lightPools";
import { applyTurfShader } from "../turfSheen";

/** A high school field's four corner poles (hs kit), 90 ft heads. */
const HALF_X = 55;
const HALF_Z = 24;
const POLE_X = HALF_X + 10.7;
const POLE_Z = HALF_Z + 12.2;
const lamps: FieldLamp[] = [-1, 1].flatMap((sx) =>
    [-1, 1].map((sz) => ({
        position: [sx * POLE_X, 28.6, sz * POLE_Z],
        target: [sx * POLE_X * 0.25, 0, sz * POLE_Z * 0.15],
        power: 1,
    })),
);

describe("lightPoolsOf", () => {
    it("centers each pool where its beam lands, sized by the throw", () => {
        const pools = lightPoolsOf(lamps);
        expect(pools).toHaveLength(4);
        const p = pools[0];
        expect(p.center).toEqual([lamps[0].target[0], lamps[0].target[2]]);
        expect(Math.hypot(...p.dir)).toBeCloseTo(1);
        // The throw points from the lamp toward the field.
        expect(Math.sign(p.dir[0])).toBe(-Math.sign(lamps[0].position[0]));
        expect(p.along).toBeGreaterThan(p.across);
        const near = lightPoolsOf([
            { ...lamps[0], position: [lamps[0].position[0] / 2, 28.6, 0] },
        ])[0];
        expect(near.along).toBeLessThan(p.along);
    });

    it("keeps at most the shader's pools", () => {
        const many = Array.from({ length: 12 }, () => lamps[0]);
        expect(lightPoolsOf(many)).toHaveLength(MAX_LIGHT_POOLS);
    });
});

describe("poolLight", () => {
    const pools = lightPoolsOf(lamps);

    it("leaves the field alone by day", () => {
        expect(poolLight(pools, 0, 0, 0)).toBe(1);
        expect(poolLight(pools, HALF_X, HALF_Z, 0)).toBe(1);
    });

    it("is brightest mid-field and falls off toward the corners", () => {
        const middle = poolLight(pools, 0, 0, 1);
        const corner = poolLight(pools, HALF_X, -HALF_Z, 1);
        const pastEnd = poolLight(pools, HALF_X + 30, 0, 1);
        expect(middle).toBeGreaterThan(1);
        expect(middle).toBeLessThanOrEqual(POOL_FLOOR + POOL_LIFT);
        expect(corner).toBeLessThan(middle * 0.8);
        expect(pastEnd).toBeLessThan(corner + 0.05);
        // A real field's max to min is 2:1 to 3:1, never a spotlit stage.
        expect(middle / corner).toBeLessThan(2.6);
        expect(corner).toBeGreaterThanOrEqual(POOL_FLOOR);
    });

    it("is symmetric for a symmetric rig", () => {
        expect(poolLight(pools, 20, 10, 1)).toBeCloseTo(
            poolLight(pools, -20, -10, 1),
        );
    });

    it("dims with the lamps' level", () => {
        const full = poolLight(pools, 0, 0, 1);
        expect(poolLight(pools, 0, 0, 0.5)).toBeCloseTo(1 + (full - 1) * 0.5);
    });
});

describe("light pool shader patch", () => {
    it("hooks chunks three's standard shader still has", () => {
        const { vertexShader, fragmentShader } = ShaderLib.standard;
        for (const chunk of LIGHT_POOL_CHUNKS.vertex)
            expect(vertexShader).toContain(chunk);
        for (const chunk of LIGHT_POOL_CHUNKS.fragment)
            expect(fragmentShader).toContain(chunk);
        expect(ShaderChunk.roughnessmap_fragment).toBeTruthy();
    });

    it("adds its uniforms and code once, after the albedo", () => {
        const shader = {
            vertexShader: ShaderLib.standard.vertexShader,
            fragmentShader: ShaderLib.standard.fragmentShader,
            uniforms: {},
        };
        const uniforms = {
            uPoolA: { value: [] as number[] },
            uPoolB: { value: [] as number[] },
            uPoolLevel: { value: 0 },
        };
        patchLightPools(shader, uniforms);
        expect(shader.uniforms).toMatchObject(uniforms);
        expect(shader.vertexShader).toContain("vPoolWorld =");
        const f = shader.fragmentShader;
        const at = f.indexOf("#include <map_fragment>");
        const pooled = f.indexOf("poolSum", at);
        expect(pooled).toBeGreaterThan(at);
        expect(pooled).toBeLessThan(
            f.indexOf("#include <roughnessmap_fragment>"),
        );
        expect(shader.fragmentShader.split("uPoolLevel > 0.0")).toHaveLength(2);
    });

    it("chains onto a material's own patch and cache key", () => {
        const material = new MeshStandardMaterial();
        const calls: string[] = [];
        material.onBeforeCompile = () => calls.push("own");
        material.customProgramCacheKey = () => "own";
        const set = applyLightPools(material);
        expect(material.customProgramCacheKey()).toBe("own:lightPools2");
        const shader = {
            vertexShader: ShaderLib.standard.vertexShader,
            fragmentShader: ShaderLib.standard.fragmentShader,
            uniforms: {} as Record<string, { value: unknown }>,
        };
        material.onBeforeCompile(shader as never, undefined as never);
        expect(calls).toEqual(["own"]);
        set(lightPoolsOf(lamps), 1);
        expect(shader.uniforms.uPoolLevel.value).toBe(1);
        const a = shader.uniforms.uPoolA.value as number[];
        expect(a).toHaveLength(MAX_LIGHT_POOLS * 4);
        expect(a.slice(0, 2)).toEqual([lamps[0].target[0], lamps[0].target[2]]);
        set([], 1);
        // No lamps: off whatever the level.
        expect(shader.uniforms.uPoolLevel.value).toBe(0);
        material.dispose();
    });

    it("composes after the turf patch, once, keyed per combination", () => {
        const detail = new Texture();
        const compiled = (synthetic: boolean, withDetail: boolean) => {
            const m = new MeshStandardMaterial();
            applyTurfShader(m, {
                synthetic,
                detail: withDetail ? detail : null,
            });
            applyLightPools(m);
            const shader = {
                vertexShader: ShaderLib.standard.vertexShader,
                fragmentShader: ShaderLib.standard.fragmentShader,
                uniforms: {} as Record<string, { value: unknown }>,
            };
            m.onBeforeCompile(shader as never, undefined as never);
            return { key: m.customProgramCacheKey(), shader };
        };
        const keys = new Set<string>();
        for (const synthetic of [false, true])
            for (const withDetail of [false, true]) {
                const { key, shader } = compiled(synthetic, withDetail);
                keys.add(key);
                const f = shader.fragmentShader;
                const v = shader.vertexShader;
                // every chunk still there once, every patch applied once
                for (const chunk of [
                    "#include <common>",
                    "#include <map_fragment>",
                    "#include <roughnessmap_fragment>",
                ])
                    expect(f.split(chunk)).toHaveLength(2);
                expect(f.split("uniform float uPoolLevel;")).toHaveLength(2);
                expect(f.split("uPoolLevel > 0.0")).toHaveLength(2);
                expect(v.split("vPoolWorld =")).toHaveLength(2);
                expect(shader.uniforms.uPoolLevel).toBeDefined();
                const pooled = f.indexOf("uPoolLevel > 0.0");
                // after the turf's albedo terms, before its roughness hook
                if (synthetic)
                    expect(pooled).toBeGreaterThan(
                        f.indexOf("uTurfLay * turfSide"),
                    );
                if (withDetail) {
                    expect(pooled).toBeGreaterThan(f.indexOf("turfPaint ="));
                    expect(pooled).toBeLessThan(
                        f.indexOf("roughnessFactor * turfRough"),
                    );
                }
                if (synthetic || withDetail) {
                    expect(f.split("varying vec3 vTurfWorld;")).toHaveLength(2);
                    expect(key).toMatch(/^turfSheen.*:lightPools2$/);
                }
            }
        // plain grass with pools, grass with detail, synthetic with and
        // without detail: four programs
        expect(keys.size).toBe(4);
    });
});
