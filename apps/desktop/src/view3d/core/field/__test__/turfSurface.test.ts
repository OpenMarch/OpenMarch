// cspell:ignore roughnessmap
import { describe, expect, it } from "vitest";
import { MeshStandardMaterial, ShaderChunk, ShaderLib, Texture } from "three";
import FieldPropertiesTemplates from "../../../../global/classes/FieldProperties.templates";
import { planField, type TurfColors } from "..";
import { hasBlockGlyphs } from "../blockDigits";
import {
    applyTurfShader,
    applyTurfSheen,
    patchTurfShader,
    TURF_SHEEN_CHUNKS,
    TURF_SPECULAR,
} from "../turfSheen";

const params = {
    homeColor: "#6442ff",
    awayColor: "#c23b3b",
    endZoneText: "",
    endZoneColor: "#1f2a5c",
};
const grass: TurfColors = {
    base: "#111111",
    stripeDark: "#222222",
    stripeLight: "#333333",
};
const grainOf = (turf?: TurfColors) =>
    planField({
        fieldProperties:
            FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES,
        style: "turf",
        params,
        turf,
    }).items.find((i) => i.type === "grain");

describe("synthetic turf", () => {
    it("grains the turf by its surface, grass by default", () => {
        expect(grainOf()).toMatchObject({ surface: "grass" });
        expect(grainOf(grass)).toMatchObject({ surface: "grass" });
        expect(grainOf({ ...grass, surface: "synthetic" })).toMatchObject({
            surface: "synthetic",
        });
    });

    it("has block numerals for every digit", () => {
        expect(hasBlockGlyphs("0123456789")).toBe(true);
        expect(hasBlockGlyphs("G")).toBe(false);
        expect(hasBlockGlyphs("")).toBe(false);
    });

    it("hooks shader chunks three still has", () => {
        const { vertexShader, fragmentShader } = ShaderLib.standard;
        for (const chunk of TURF_SHEEN_CHUNKS.vertex)
            expect(vertexShader).toContain(chunk);
        for (const chunk of TURF_SHEEN_CHUNKS.fragment)
            expect(fragmentShader).toContain(chunk);
        expect(ShaderChunk.map_fragment).toContain("diffuseColor");
        const shader = {
            vertexShader,
            fragmentShader,
            uniforms: {} as Record<string, { value: unknown }>,
        };
        patchTurfShader(shader, { synthetic: true, lay: 0.02 });
        expect(shader.uniforms.uTurfLay.value).toBe(0.02);
        expect(shader.vertexShader).toContain("vTurfWorld =");
        expect(shader.fragmentShader).toContain("uTurfLay * turfSide");
        expect(shader.fragmentShader).toContain("fwidth(turfTuft)");
        // The fibers' dull specular, set after three's own.
        const lit = shader.fragmentShader.indexOf(
            "#include <lights_physical_fragment>",
        );
        const dulled = shader.fragmentShader.indexOf("material.specularF90 *=");
        expect(lit).toBeGreaterThan(-1);
        expect(dulled).toBeGreaterThan(lit);
        // No detail map, no detail code.
        expect(shader.fragmentShader).not.toContain("uTurfDetail");
    });

    it("adds blade detail to grass without the synthetic terms", () => {
        const { vertexShader, fragmentShader } = ShaderLib.standard;
        expect(ShaderChunk.roughnessmap_fragment).toContain("roughnessFactor");
        expect(ShaderChunk.normal_fragment_begin).toContain("vec3 normal");
        const detail = new Texture();
        const shader = {
            vertexShader,
            fragmentShader,
            uniforms: {} as Record<string, { value: unknown }>,
        };
        patchTurfShader(shader, { synthetic: false, detail });
        const f = shader.fragmentShader;
        expect(shader.uniforms.uTurfDetail.value).toBe(detail);
        expect(f).toContain("uniform sampler2D uTurfDetail;");
        expect(f).not.toContain("uTurfLay * turfSide");
        expect(f).not.toContain("material.specularF90 *=");
        // Each hook lands after three's own chunk, in shader order.
        const after = (chunk: string, code: string) => {
            const at = f.indexOf(chunk);
            expect(at).toBeGreaterThan(-1);
            expect(f.indexOf(code)).toBeGreaterThan(at);
            return f.indexOf(code);
        };
        const sampled = after(
            "#include <map_fragment>",
            "texture2D(uTurfDetail",
        );
        const rough = after(
            "#include <roughnessmap_fragment>",
            "roughnessFactor * turfRough",
        );
        const tilted = after(
            "#include <normal_fragment_maps>",
            "normal = normalize(normal + mat3(viewMatrix)",
        );
        expect(sampled).toBeLessThan(rough);
        expect(rough).toBeLessThan(tilted);
    });

    it("leaves plain grass without detail on three's own program", () => {
        const m = new MeshStandardMaterial();
        const key = m.customProgramCacheKey();
        applyTurfShader(m, { synthetic: false, detail: null });
        expect(m.customProgramCacheKey()).toBe(key);
    });

    it("keys the program by synthetic and detail", () => {
        const keyOf = (synthetic: boolean, detail: Texture | null) => {
            const m = new MeshStandardMaterial();
            applyTurfShader(m, { synthetic, detail });
            return m.customProgramCacheKey();
        };
        const t = new Texture();
        const keys = new Set([
            keyOf(true, null),
            keyOf(true, t),
            keyOf(false, t),
        ]);
        expect(keys.size).toBe(3);
    });

    it("dulls the fibers' specular well below a plain dielectric's", () => {
        expect(TURF_SPECULAR).toBeGreaterThan(0);
        expect(TURF_SPECULAR).toBeLessThan(0.5);
    });

    it("gives the material its own program", () => {
        const m = new MeshStandardMaterial();
        applyTurfSheen(m);
        expect(m.customProgramCacheKey()).toMatch(/^turfSheen/);
    });
});
