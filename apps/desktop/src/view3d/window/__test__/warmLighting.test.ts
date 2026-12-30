// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest";
import { PerspectiveCamera, Scene, SpotLight } from "three";
import {
    createEnvironment,
    setTexturePainting,
    shadowRegionForField,
} from "@/view3d/core/environment";
import { buildHs } from "@/view3d/core/kits/hs";
import {
    warmLightingPresets,
    warmVariants,
    type ShaderCompiler,
} from "../warmLighting";

beforeAll(() => setTexturePainting(false));

function setup() {
    const scene = new Scene();
    const env = createEnvironment();
    const kit = buildHs({
        footprint: { minX: -54.86, maxX: 54.86, minZ: -48.77, maxZ: 0 },
        params: {
            homeColor: "#6442ff",
            awayColor: "#c23b3b",
            endZoneText: "",
            endZoneColor: "#1f2a5c",
        },
        quality: "high",
    });
    scene.add(env.root, kit.root);
    const spots: SpotLight[] = [];
    kit.root.traverse((o) => {
        if (o instanceof SpotLight) spots.push(o);
    });
    /** Which lights each compile saw on: sun, then whether the spots were. */
    const compiled: { sun: boolean; spots: boolean }[] = [];
    const gl: ShaderCompiler = {
        compileAsync: (s) => {
            expect(s).toBe(scene);
            compiled.push({
                sun: env.sun.visible,
                spots: spots.every((p) => p.visible),
            });
            return Promise.resolve(s);
        },
    };
    return { scene, env, kit, spots, compiled, gl };
}

describe("warmLightingPresets", () => {
    it("compiles the scene lit by each of the kit's other presets", async () => {
        const { scene, env, kit, compiled, gl } = setup();
        env.setLighting("day", kit.focus);
        kit.setLighting("day");

        await warmLightingPresets(gl, scene, new PerspectiveCamera(), {
            env,
            kit,
            current: "day",
        });

        // hs offers day, dusk and night: both light the lamps, and night's
        // moon uses the sun's light (without a shadow).
        expect(compiled).toEqual([
            { sun: true, spots: true },
            { sun: true, spots: true },
        ]);
        env.dispose();
        kit.dispose();
    });

    it("puts the current preset back before the next frame", async () => {
        const { scene, env, kit, spots, gl } = setup();
        env.setLighting("night", kit.focus);
        kit.setLighting("night");
        const exposure = env.exposure;
        const sunVisible = env.sun.visible;
        const sunIntensity = env.sun.intensity;

        await warmLightingPresets(gl, scene, new PerspectiveCamera(), {
            env,
            kit,
            current: "night",
        });

        expect(env.sun.visible).toBe(sunVisible);
        expect(env.sun.intensity).toBe(sunIntensity);
        expect(env.exposure).toBe(exposure);
        expect(spots.every((s) => s.visible && s.intensity > 0)).toBe(true);
        env.dispose();
        kit.dispose();
    });

    it("binds each preset's target before its compile, then the current one's", async () => {
        const { scene, env, kit, gl } = setup();
        env.setLighting("day", kit.focus);
        kit.setLighting("day");
        const bound: string[] = [];
        const compiled: string[] = [];
        const tracking: ShaderCompiler = {
            compileAsync: (s) => {
                compiled.push(bound[bound.length - 1]);
                return gl.compileAsync(s, new PerspectiveCamera());
            },
        };

        await warmLightingPresets(tracking, scene, new PerspectiveCamera(), {
            env,
            kit,
            current: "day",
            bindTargetFor: (preset) => bound.push(preset),
        });

        expect(compiled).toEqual(["dusk", "night"]);
        expect(bound[bound.length - 1]).toBe("day");
        env.dispose();
        kit.dispose();
    });

    it("keeps the drawn sun shadow map, though other presets fit other sizes", async () => {
        const { scene, env, kit, gl } = setup();
        env.setShadowRegion(
            shadowRegionForField({
                minX: -54.86,
                maxX: 54.86,
                minZ: -48.77,
                maxZ: 0,
            }),
        );
        env.setLighting("day", kit.focus);
        kit.setLighting("day");
        const shadow = env.sun.shadow;
        const size = shadow.mapSize.clone();
        let disposed = false;
        const drawn = {
            dispose: () => {
                disposed = true;
            },
        } as unknown as NonNullable<typeof shadow.map>;
        shadow.map = drawn;

        await warmLightingPresets(gl, scene, new PerspectiveCamera(), {
            env,
            kit,
            current: "day",
        });

        expect(shadow.mapSize.equals(size)).toBe(true);
        expect(shadow.map).toBe(drawn);
        expect(disposed).toBe(false);
        shadow.map = null;
        env.dispose();
        kit.dispose();
    });
});

describe("warmVariants", () => {
    it("compiles each tier's state in one task and puts the current one back", async () => {
        const { scene, env } = setup();
        env.setLighting("day");
        const camera = new PerspectiveCamera();
        const seen: boolean[] = [];
        const gl: ShaderCompiler = {
            compileAsync: (s) => {
                seen.push(env.sun.castShadow);
                return Promise.resolve(s);
            },
        };
        const shadows = (on: boolean) => () =>
            env.setShadows({ on, maxMapSize: 4096 });
        await warmVariants(
            gl,
            scene,
            camera,
            [shadows(false), shadows(true)],
            shadows(true),
        );
        expect(seen).toEqual([false, true]);
        expect(env.sun.castShadow).toBe(true);
    });
});
