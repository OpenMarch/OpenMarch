// @vitest-environment node
import { describe, expect, it } from "vitest";
import {
    DirectionalLight,
    Group,
    PointLight,
    ShaderMaterial,
    Mesh,
    PlaneGeometry,
    SpotLight,
} from "three";
import {
    buildLampGlare,
    markGlareHalo,
    setGlareBloom,
    setKitShadows,
} from "..";

describe("setKitShadows", () => {
    it("turns the lights built with shadows off and back on", () => {
        const root = new Group();
        const spot = new SpotLight();
        spot.castShadow = true;
        const plain = new SpotLight();
        const point = new PointLight();
        root.add(spot, plain, point);

        setKitShadows(root, false);
        expect([spot, plain, point].map((l) => l.castShadow)).toEqual([
            false,
            false,
            false,
        ]);
        setKitShadows(root, true);
        // Only the light built to cast casts again.
        expect([spot, plain, point].map((l) => l.castShadow)).toEqual([
            true,
            false,
            false,
        ]);
    });

    it("leaves lights outside the root alone", () => {
        const root = new Group();
        const sun = new DirectionalLight();
        sun.castShadow = true;
        setKitShadows(root, false);
        expect(sun.castShadow).toBe(true);
    });
});

describe("setGlareBloom", () => {
    it("switches marked uniforms, and nothing else", () => {
        const material = new ShaderMaterial({
            uniforms: { uHalo: { value: 1 }, uTight: { value: 3 } },
        });
        markGlareHalo(material, {
            bloom: { uHalo: 0.3, uTight: 2.2 },
            noBloom: { uHalo: 1, uTight: 3 },
        });
        const other = new ShaderMaterial({ uniforms: { uHalo: { value: 7 } } });
        const root = new Group();
        root.add(
            new Mesh(new PlaneGeometry(), material),
            new Mesh(new PlaneGeometry(), other),
        );
        const version = material.version;

        setGlareBloom(root, true);
        expect(material.uniforms.uHalo.value).toBe(0.3);
        expect(material.uniforms.uTight.value).toBe(2.2);
        expect(other.uniforms.uHalo.value).toBe(7);
        setGlareBloom(root, false);
        expect(material.uniforms.uHalo.value).toBe(1);
        expect(material.uniforms.uTight.value).toBe(3);
        // Uniforms only: the program stays.
        expect(material.version).toBe(version);
    });

    it("gives lamp glare its own halo without bloom, at any build", () => {
        const sprite = {
            position: [0, 10, 0] as [number, number, number],
            aim: [0, -1, 0] as [number, number, number],
            power: 1,
            size: 1,
        };
        for (const halo of [true, false]) {
            const glare = buildLampGlare([sprite], { halo });
            const uniforms = (glare.mesh.material as ShaderMaterial).uniforms;
            setGlareBloom(glare.mesh, false);
            expect(uniforms.uHalo.value).toBe(1);
            setGlareBloom(glare.mesh, true);
            expect(uniforms.uHalo.value).toBe(0.15);
            glare.dispose();
        }
    });
});
