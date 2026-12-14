// @vitest-environment node
import { describe, expect, it } from "vitest";
import { MeshBasicMaterial } from "three";
import { createEnvironment, GROUND_LAYER, setGroundLayer } from "..";
import { buildBlank } from "../../kits/blank";
import { setTexturePainting } from "../textures";

describe("ground layers", () => {
    it("stack from the land up to the selection rings", () => {
        const order = [
            GROUND_LAYER.ground,
            GROUND_LAYER.land,
            GROUND_LAYER.site,
            GROUND_LAYER.lots,
            GROUND_LAYER.track,
            GROUND_LAYER.decal,
            GROUND_LAYER.field,
            GROUND_LAYER.contact,
            GROUND_LAYER.selection,
        ];
        expect([...order].sort((a, b) => a - b)).toEqual(order);
        expect(new Set(order).size).toBe(order.length);
    });

    it("draws a higher level in front", () => {
        const field = setGroundLayer(
            new MeshBasicMaterial(),
            GROUND_LAYER.field,
        );
        const ring = setGroundLayer(
            new MeshBasicMaterial(),
            GROUND_LAYER.selection,
        );
        expect(ring.polygonOffsetFactor).toBeLessThan(
            field.polygonOffsetFactor,
        );
        expect(ring.polygonOffsetUnits).toBeLessThan(field.polygonOffsetUnits);
    });

    it("draws the field at its true depth, so it never covers marchers' feet", () => {
        const field = setGroundLayer(
            new MeshBasicMaterial(),
            GROUND_LAYER.field,
        );
        expect(field.polygonOffset).toBe(false);
        // Everything under the field is pushed back, not pulled forward.
        for (const level of [GROUND_LAYER.ground, GROUND_LAYER.decal]) {
            const m = setGroundLayer(new MeshBasicMaterial(), level);
            expect(m.polygonOffset).toBe(true);
            expect(m.polygonOffsetFactor).toBeGreaterThan(0);
            expect(m.polygonOffsetUnits).toBeGreaterThan(0);
        }
    });
});

describe("surroundings", () => {
    it("the blank venue opts out of the land and horizon", () => {
        setTexturePainting(false);
        const kit = buildBlank({
            footprint: { minX: -54.86, maxX: 54.86, minZ: -48.77, maxZ: 0 },
            params: {
                homeColor: "#6442ff",
                awayColor: "#c23b3b",
                endZoneText: "",
                endZoneColor: "#1f2a5c",
            },
            quality: "high",
        });
        expect(kit.surroundings).toBe(false);
        const env = createEnvironment({ quality: "high" });
        env.setSurroundings(false);
        env.setLighting("day", kit.focus);
        expect(env.land?.mesh.visible).toBe(false);
        expect(env.horizon?.mesh.visible).toBe(false);
        env.setSurroundings(true);
        expect(env.land?.mesh.visible).toBe(true);
        expect(env.horizon?.mesh.visible).toBe(true);
        env.dispose();
        kit.dispose();
    });
});

describe("land roads", () => {
    it("carries up to four of the venue's roads on across the land", () => {
        const env = createEnvironment({ quality: "high" });
        const u = (env.land!.mesh.material as { uniforms: Record<string, any> })
            .uniforms;
        expect(u.uRoadCount.value).toBe(0);
        env.setLandRoads([
            { along: "x", at: 138, width: 8 },
            { along: "z", at: 285, to: 228, width: 8 },
        ]);
        expect(u.uRoadCount.value).toBe(2);
        expect(u.uRoads.value[0].toArray()).toEqual([0, 138, -1e6, 1e6]);
        expect(u.uRoads.value[1].toArray()).toEqual([1, 285, -1e6, 228]);
        expect(u.uRoadHalf.value.slice(0, 2)).toEqual([4, 4]);
        const many = Array.from({ length: 6 }, (_, i) => ({
            along: "x" as const,
            at: i,
            width: 6,
        }));
        env.setLandRoads(many);
        expect(u.uRoadCount.value).toBe(4);
        env.setLandRoads([]);
        expect(u.uRoadCount.value).toBe(0);
        env.dispose();
    });
});
