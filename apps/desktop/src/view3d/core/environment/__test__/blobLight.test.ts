// @vitest-environment node
import { describe, expect, it } from "vitest";
import { Group, SpotLight } from "three";
import {
    blobLightOf,
    collectBlobLamps,
    lightingValues,
    spreadLamps,
    type BlobLamp,
} from "..";
import { buildHs } from "../../kits/hs";
import { setTexturePainting } from "../textures";

const lamp = (x: number, z: number, weight = 1, y = 25): BlobLamp => ({
    x,
    y,
    z,
    weight,
});

describe("blob light", () => {
    it("follows the sun by day, falling away from it", () => {
        const light = blobLightOf(lightingValues("day"), [lamp(0, 0)]);
        expect(light.kind).toBe("sun");
        if (light.kind !== "sun") return;
        const [x, y, z] = lightingValues("day").sun.offset;
        // the shadow points away from the sun on the ground
        expect(light.dx * x + light.dz * z).toBeLessThan(0);
        expect(Math.hypot(light.dx, light.dz)).toBeCloseTo(1, 6);
        expect(light.elevation).toBeCloseTo(Math.atan2(y, Math.hypot(x, z)), 6);
    });

    it("keeps only the round blob where the sun's real shadows are on", () => {
        expect(blobLightOf(lightingValues("day"), [], true).kind).toBe(
            "contact",
        );
        // a moon casts no real shadow, so the lamps' streaks stay
        expect(
            blobLightOf(lightingValues("night"), [lamp(-60, -40)], true).kind,
        ).toBe("lamps");
    });

    it("ignores a moon too faint for shadows and uses the lamps", () => {
        const light = blobLightOf(lightingValues("night"), [
            lamp(-60, -40),
            lamp(60, 40),
        ]);
        expect(light.kind).toBe("lamps");
    });

    it("is ambient with no sun and no lit lamp", () => {
        expect(blobLightOf(lightingValues("house"), []).kind).toBe("ambient");
        expect(
            blobLightOf(lightingValues("roofClosed"), [lamp(0, 0, 0)]).kind,
        ).toBe("ambient");
    });

    it("spreads to four lamps, merging a bank's spots into one", () => {
        // four poles, two spots each, a meter apart
        const poles = [
            [-60, -40],
            [60, -40],
            [-60, 40],
            [60, 40],
        ];
        const lamps = poles.flatMap(([x, z]) => [lamp(x, z), lamp(x + 1, z)]);
        const picked = spreadLamps(lamps, 4);
        expect(picked).toHaveLength(4);
        expect(picked.map((l) => l.weight)).toEqual([2, 2, 2, 2]);
        const corners = picked
            .map((l) => `${Math.sign(l.x)},${Math.sign(l.z)}`)
            .sort();
        expect(corners).toEqual(["-1,-1", "-1,1", "1,-1", "1,1"]);
    });

    it("keeps one lamp when every lamp stands together", () => {
        const picked = spreadLamps([lamp(0, 0), lamp(0.2, 0.3)], 4);
        expect(picked).toHaveLength(1);
        expect(picked[0].weight).toBe(2);
    });

    it("collects only lit spot lights, at their world positions", () => {
        const root = new Group();
        root.position.set(10, 0, 0);
        const on = new SpotLight(0xffffff, 2);
        on.position.set(5, 20, -3);
        const off = new SpotLight(0xffffff, 0);
        off.visible = false;
        root.add(on, off);
        const lamps = collectBlobLamps(root);
        expect(lamps).toEqual([{ x: 15, y: 20, z: -3, weight: 2 }]);
    });

    it("finds the high school's poles at night and none by day", () => {
        setTexturePainting(false);
        const kit = buildHs({
            footprint: { minX: -54.86, maxX: 54.86, minZ: -48.77, maxZ: 0 },
            params: {
                homeColor: "#6442ff",
                awayColor: "#c23b3b",
                endZoneText: "",
                endZoneColor: "#1f2a5c",
            },
            quality: "low",
        });
        kit.setLighting("night");
        const night = collectBlobLamps(kit.root);
        expect(night.length).toBeGreaterThanOrEqual(2);
        for (const l of night) expect(l.y).toBeGreaterThan(10);
        kit.setLighting("day");
        expect(collectBlobLamps(kit.root)).toEqual([]);
        kit.dispose();
    });
});
