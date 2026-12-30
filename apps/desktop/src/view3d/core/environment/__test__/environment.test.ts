import { beforeAll, describe, expect, it, vi } from "vitest";
import {
    Color,
    InstancedMesh,
    Mesh,
    ShaderChunk,
    Object3D,
    SpotLight,
    Vector3,
    type BufferGeometry,
    type MeshStandardMaterial,
} from "three";
import type { LightingPreset, SeatRow } from "../../types";
import {
    buildCrowd,
    createEnvironment,
    crowdBlockGeometry,
    createSharedMaterials,
    defaultCrowdPalette,
    FT,
    fogAmount,
    FOG_FIELD_DISTANCE,
    FOG_FIELD_MAX,
    HORIZON_NEAR_RADIUS,
    installHaze,
    landGeometry,
    includePoints,
    shadowRegionForField,
    SKY_RADIUS,
    LIGHTING_PRESET_IDS,
    lightingValues,
    lightPole,
    PERSON_SPACING,
    setTexturePainting,
    videoBoard,
} from "..";
import { drawnNow } from "./crowdDrawn";

beforeAll(() => setTexturePainting(false));

const triangles = (g: BufferGeometry) =>
    (g.index ? g.index.count : g.getAttribute("position").count) / 3;

/** A straight stand: `rows` rows of `length` meters along X, rising in Y and Z. */
function straightRows(
    rows: number,
    length: number,
    side: SeatRow["side"] = "home",
): SeatRow[] {
    return Array.from({ length: rows }, (_, i) => ({
        points: [
            [-length / 2, 1 + i * 0.3, 10 + i * 0.8],
            [length / 2, 1 + i * 0.3, 10 + i * 0.8],
        ],
        closed: false,
        depth: 0.8,
        side,
    }));
}

describe("lighting presets", () => {
    it("ports the demo's SKY table in meters", () => {
        const day = lightingValues("day");
        expect(day.skyTop).toBe(0x2f6fc9);
        expect(day.skyBottom).toBe(0xcfe0ef);
        expect(day.hemisphere).toEqual({
            sky: 0xcfe3ff,
            ground: 0x4a5d33,
            intensity: 1.1,
        });
        expect(day.sun.intensity).toBe(2.3);
        expect(day.sun.offset[0]).toBeCloseTo(300 * FT);
        expect(day.sun.offset[1]).toBeCloseTo(520 * FT);
        expect(day.sun.offset[2]).toBeCloseTo(260 * FT);
        expect(day.kit.lampsOn).toBe(false);

        const dusk = lightingValues("dusk");
        expect(dusk.exposure).toBe(1.05);
        expect(dusk.kit.lampScale).toBe(0.6);
        const night = lightingValues("night");
        expect(night.exposure).toBe(1.15);
        // A faint moon, not the sun: no shadow map.
        expect(night.sun.intensity).toBeGreaterThan(0);
        expect(night.sun.castShadow).toBe(false);
        expect(night.kit.lampsOn).toBe(true);
    });

    it("ports the roof closed and gym presets", () => {
        const closed = lightingValues("roofClosed");
        expect(closed.sun.intensity).toBe(0);
        expect(closed.hemisphere.sky).toBe(0xfff1e0);
        expect(closed.kit.roofOpen).toBe(false);
        expect(closed.kit.barEmissive).toBe(2);
        const house = lightingValues("house");
        const show = lightingValues("show");
        expect(house.skyVisible).toBe(false);
        expect(house.kit.panelEmissive).toBe(1.4);
        expect(house.kit.showSpotIntensity).toBe(0);
        expect(show.hemisphere.intensity).toBe(0.12);
        expect(show.exposure).toBe(1.2);
        expect(show.kit.showSpotIntensity).toBe(2.4);
        expect(show.kit.overheadIntensity).toBe(0.1);
    });

    it("has finite values for every preset", () => {
        for (const id of LIGHTING_PRESET_IDS) {
            const v = lightingValues(id);
            const nums = [
                v.exposure,
                v.hemisphere.intensity,
                v.sun.intensity,
                ...v.sun.offset,
            ];
            nums.forEach((n) => expect(Number.isFinite(n)).toBe(true));
        }
        expect(LIGHTING_PRESET_IDS.sort()).toEqual(
            ["day", "dusk", "house", "night", "roofClosed", "show"].sort(),
        );
    });
});

describe("fog", () => {
    const venues = [undefined, "markDiesel", "nightpound"];
    const all = venues.flatMap((venue) =>
        LIGHTING_PRESET_IDS.map((preset) => ({
            name: `${venue ?? "shared"} ${preset}`,
            v: lightingValues(preset, venue),
        })),
    );

    it("never takes more than 3% contrast off the field at 120 m", () => {
        for (const { v } of all)
            expect(
                fogAmount(FOG_FIELD_DISTANCE, v.fogDensity),
            ).toBeLessThanOrEqual(FOG_FIELD_MAX);
    });

    it("lifts the far stands outdoors by day", () => {
        for (const preset of ["day", "dusk"] as const) {
            const lift = fogAmount(250, lightingValues(preset).fogDensity);
            expect(lift).toBeGreaterThan(0.07);
            expect(lift).toBeLessThan(0.15);
        }
    });

    it("grows with distance and keeps the horizon about as tuned", () => {
        for (const { name, v } of all) {
            let last = 0;
            for (let d = 0; d <= SKY_RADIUS; d += 10) {
                const f = fogAmount(d, v.fogDensity);
                expect(f, `${name} at ${d} m`).toBeGreaterThanOrEqual(last);
                last = f;
            }
        }
        // The treeline's own haze (0.34 by day) was tuned against the old fog.
        const day = lightingValues("day");
        expect(
            fogAmount(HORIZON_NEAR_RADIUS, day.fogDensity) - day.sky.nearHaze,
        ).toBeLessThan(0.1);
    });

    it("patches three's FogExp2 with the haze curve", () => {
        expect(installHaze()).toBe(true);
        expect(installHaze()).toBe(true);
        expect(ShaderChunk.fog_fragment).toContain("vFogDepth - 80.0");
        expect(ShaderChunk.fog_fragment.match(/fogFactor =/g)).toHaveLength(2);
    });

    it("turns the ground fog-colored where it meets the sky", () => {
        // The sky dome's bottom is the fog color; ground at its edge must match.
        for (const { name, v } of all) {
            if (!v.skyVisible) continue;
            expect(fogAmount(SKY_RADIUS, v.fogDensity), name).toBeGreaterThan(
                0.93,
            );
        }
    });

    it("has no haze indoors", () => {
        for (const preset of ["house", "show"] as const)
            expect(lightingValues(preset).fogDensity).toBe(0);
    });
});

describe("createEnvironment", () => {
    it("fits the sun's shadow to a field and goes back without one", () => {
        const env = createEnvironment();
        env.setShadowRegion(
            shadowRegionForField({ minX: -55, maxX: 55, minZ: -49, maxZ: 0 }),
        );
        const fit = env.shadowFit!;
        expect(fit.texel).toBeLessThan(0.07);
        expect(env.sun.shadow.mapSize.x).toBe(fit.mapWidth);
        expect(env.sun.shadow.camera.right).toBe(fit.right);
        expect(env.sun.shadow.normalBias).toBeGreaterThan(0);
        // A preset change keeps the fit, along the new sun.
        env.setLighting("dusk");
        expect(env.shadowFit).not.toBe(fit);
        const toSun = env.sun.position.clone().sub(env.sun.target.position);
        expect(toSun.normalize().x).toBeLessThan(-0.9);
        env.setShadowRegion(null);
        expect(env.shadowFit).toBeNull();
        expect(env.sun.shadow.mapSize.x).toBe(2048);
        expect(env.sun.shadow.camera.right).toBeCloseTo(420 * FT);
        env.dispose();
    });

    it("applies a preset to the rig", () => {
        const env = createEnvironment({ focus: [0, 0, -24] });
        const v = env.setLighting("dusk");
        expect(env.hemisphere.intensity).toBe(v.hemisphere.intensity);
        expect(env.sun.color.getHex()).toBe(0xffa860);
        expect(env.sun.castShadow).toBe(true);
        expect(env.fog.color.getHex()).toBe(v.fog);
        expect(env.fog.density).toBe(v.fogDensity);
        expect(env.exposure).toBe(1.05);
        expect(env.sun.position.z).toBeCloseTo(-24 + -60 * FT);
        expect(env.sun.target.position.z).toBe(-24);
        env.dispose();
    });

    it("leaves a faint moon at night, and no sun or shadows indoors", () => {
        const env = createEnvironment();
        env.setLighting("night");
        // The moon gives walls a lit side; it isn't worth a shadow map.
        expect(env.sun.castShadow).toBe(false);
        expect(env.sun.visible).toBe(true);
        expect(env.sun.intensity).toBeLessThan(1);
        env.setLighting("house");
        expect(env.sky.mesh.visible).toBe(false);
        expect(env.sun.visible).toBe(false);
        env.setLighting("day");
        expect(env.sky.mesh.visible).toBe(true);
        expect(env.sun.castShadow).toBe(true);
        expect(env.sun.visible).toBe(true);
        env.dispose();
    });

    it("never casts shadows at low quality", () => {
        const env = createEnvironment({ quality: "low" });
        env.setLighting("day");
        expect(env.sun.castShadow).toBe(false);
        env.dispose();
    });

    it("turns sun shadows on and off live, across presets", () => {
        const env = createEnvironment();
        env.setLighting("day");
        env.setShadows({ on: false, maxMapSize: 0 });
        expect(env.sun.castShadow).toBe(false);
        env.setLighting("dusk");
        expect(env.sun.castShadow).toBe(false);
        env.setShadows({ on: true, maxMapSize: 4096 });
        expect(env.sun.castShadow).toBe(true);
        // The moon stays too faint to cast whatever the tier says.
        env.setLighting("night");
        expect(env.sun.castShadow).toBe(false);
        env.dispose();
    });

    it("caps the fitted map at the tier's size, with a texel-sized bias", () => {
        const env = createEnvironment();
        env.setLighting("day");
        env.setShadowRegion(
            includePoints(
                shadowRegionForField({
                    minX: -60,
                    maxX: 60,
                    minZ: -30,
                    maxZ: 30,
                }),
                [
                    [-80, 25, 60],
                    [80, 25, -60],
                ],
            ),
        );
        const high = env.shadowFit!;
        expect(Math.max(high.mapWidth, high.mapHeight)).toBeGreaterThan(2048);
        const highBias = env.sun.shadow.normalBias;
        env.setShadows({ on: true, maxMapSize: 2048 });
        const medium = env.shadowFit!;
        expect(Math.max(medium.mapWidth, medium.mapHeight)).toBe(2048);
        expect(medium.texel).toBeGreaterThan(high.texel);
        expect(env.sun.shadow.mapSize.x).toBe(medium.mapWidth);
        expect(env.sun.shadow.normalBias).toBeGreaterThan(highBias);
        env.setShadows({ on: true, maxMapSize: 4096 });
        expect(env.shadowFit!.mapWidth).toBe(high.mapWidth);
        env.dispose();
    });

    it("disposes the sky, horizon and land", () => {
        const env = createEnvironment();
        const spies = [
            vi.spyOn(env.sky.mesh.geometry, "dispose"),
            vi.spyOn(env.horizon!.mesh.geometry, "dispose"),
            vi.spyOn(env.land!.mesh.geometry, "dispose"),
        ];
        env.dispose();
        for (const spy of spies) expect(spy).toHaveBeenCalled();
    });

    it("builds no horizon or land at low quality, to add no draw calls", () => {
        const env = createEnvironment({ quality: "low" });
        expect(env.horizon).toBeNull();
        expect(env.land).toBeNull();
        env.dispose();
    });

    it("shows the horizon and land only with the sky", () => {
        const env = createEnvironment();
        env.setLighting("house");
        expect(env.horizon!.mesh.visible).toBe(false);
        expect(env.land!.mesh.visible).toBe(false);
        env.setLighting("night");
        expect(env.horizon!.mesh.visible).toBe(true);
        expect(env.land!.mesh.visible).toBe(true);
        env.dispose();
    });

    it("faces the land upward", () => {
        const g = landGeometry(8);
        const pos = g.getAttribute("position");
        const index = g.getIndex()!;
        // Skips the first ring's zero-area triangles at the center.
        for (let t = 0; t < index.count; t += 3) {
            const a = new Vector3().fromBufferAttribute(pos, index.getX(t));
            const b = new Vector3().fromBufferAttribute(pos, index.getX(t + 1));
            const c = new Vector3().fromBufferAttribute(pos, index.getX(t + 2));
            const n = b.sub(a).cross(c.sub(a));
            if (n.lengthSq() > 1e-6) expect(n.y).toBeGreaterThan(0);
        }
        g.dispose();
    });

    it("keeps the land between the kits' ground plane and their paint", () => {
        const env = createEnvironment();
        const y = env.land!.mesh.position.y;
        expect(y).toBeGreaterThan(-0.3 * FT);
        expect(y).toBeLessThan(-0.3 * FT + 0.02);
        env.dispose();
    });
});

describe("lightPole", () => {
    it("toggles its spot and lamp", () => {
        const shared = createSharedMaterials();
        const pole = lightPole(27, [0, 0, 30], shared);
        const spot = pole.object.children.find(
            (c): c is SpotLight => c instanceof SpotLight,
        )!;
        expect(spot.intensity).toBe(0);
        expect(spot.visible).toBe(false);
        pole.setOn(true, 0.5);
        expect(spot.intensity).toBeCloseTo(0.8);
        expect(spot.visible).toBe(true);
        expect(spot.position.y).toBeCloseTo(27 + 4 * FT);
        pole.setOn(false);
        expect(spot.intensity).toBe(0);
        expect(spot.visible).toBe(false);
        pole.dispose();
        shared.dispose();
    });
});

describe("videoBoard", () => {
    it("builds frame, screen and legs", () => {
        const shared = createSharedMaterials();
        const withLegs = videoBoard(29, 16, 10, shared);
        expect(withLegs.object.children).toHaveLength(4);
        const noLegs = videoBoard(33.5, 17.7, 0, shared);
        expect(noLegs.object.children).toHaveLength(2);
        const meshes: Mesh[] = [];
        withLegs.object.traverse((o) => {
            if (o instanceof Mesh) meshes.push(o);
        });
        expect(meshes).toHaveLength(4);
        withLegs.dispose();
        noLegs.dispose();
        shared.dispose();
    });
});

describe("buildCrowd", () => {
    it("is a single InstancedMesh with a sane count", () => {
        const rows = straightRows(10, 60);
        const crowd = buildCrowd(rows, { density: 1 });
        expect(crowd.mesh).toBeInstanceOf(InstancedMesh);
        expect(crowd.mesh.count).toBe(crowd.count);
        // 60 m / 0.64 m is about 94 slots per row, minus aisles.
        const perRow = Math.floor(60 / PERSON_SPACING) + 1;
        expect(crowd.count).toBeLessThan(10 * perRow);
        expect(crowd.count).toBeGreaterThan(10 * perRow * 0.8);
        crowd.dispose();
    });

    it("leaves aisles", () => {
        const rows = straightRows(1, 40);
        const full = buildCrowd(rows, { density: 1, aisleEvery: 1e9 });
        const aisled = buildCrowd(rows, { density: 1, aisleEvery: 18 });
        expect(aisled.count).toBeLessThan(full.count);
        full.dispose();
        aisled.dispose();
    });

    it("scales with density and halves at low quality", () => {
        const rows = straightRows(20, 80);
        const high = buildCrowd(rows, { density: 0.8 });
        const low = buildCrowd(rows, { density: 0.8, quality: "low" });
        const none = buildCrowd(rows, { density: 0 });
        expect(low.count).toBeLessThan(high.count * 0.65);
        expect(low.count).toBeGreaterThan(high.count * 0.35);
        expect(none.count).toBe(0);
        [high, low, none].forEach((c) => c.dispose());
    });

    it("is deterministic and finite", () => {
        const rows = straightRows(5, 30);
        const a = buildCrowd(rows);
        const b = buildCrowd(rows);
        expect(Array.from(a.mesh.instanceMatrix.array)).toEqual(
            Array.from(b.mesh.instanceMatrix.array),
        );
        for (const n of a.mesh.instanceMatrix.array) {
            expect(Number.isFinite(n)).toBe(true);
        }
        a.dispose();
        b.dispose();
    });

    it("handles closed rows and empty input", () => {
        const ring: SeatRow = {
            points: [
                [-10, 1, -10],
                [10, 1, -10],
                [10, 1, 10],
                [-10, 1, 10],
            ],
            closed: true,
            depth: 0.8,
            side: "neutral",
        };
        const closed = buildCrowd([ring], { density: 1 });
        const open = buildCrowd([{ ...ring, closed: false }], { density: 1 });
        expect(closed.count).toBeGreaterThan(open.count);
        const empty = buildCrowd([]);
        expect(empty.count).toBe(0);
        expect(empty.clearAround([0, 0, 0], 5)).toBe(0);
        [closed, open, empty].forEach((c) => c.dispose());
    });

    it("uses the palette for the row's side", () => {
        const palette = { home: [0xff0000], away: [0x00ff00], neutral: [0] };
        const crowd = buildCrowd(straightRows(2, 10, "away"), {
            density: 1,
            palette,
        });
        const c = crowd.mesh.instanceColor!;
        expect(c.getX(0)).toBeCloseTo(0);
        expect(c.getY(0)).toBeCloseTo(1);
        crowd.dispose();
    });

    it("builds a palette from venue params", () => {
        const p = defaultCrowdPalette({
            homeColor: "#112233",
            awayColor: "bad",
        });
        expect(p.home[0]).toBe(0x112233);
        expect(p.away[0]).toBe(0xc23b3b);
    });

    it("setLevel dims every style from its own colors, and back", () => {
        for (const style of ["blocks", "people"] as const) {
            const crowd = buildCrowd(straightRows(3, 20), {
                density: 1,
                style,
            });
            const colors = [crowd.mesh, crowd.near]
                .filter((m) => m !== null)
                .map((m) => (m.material as MeshStandardMaterial).color);
            const full = colors.map((c) => c.r);
            crowd.setLevel(0.5);
            crowd.setLevel(0.5);
            colors.forEach((c, i) => expect(c.r).toBeCloseTo(full[i] / 2, 6));
            crowd.setLevel(1);
            colors.forEach((c, i) => expect(c.r).toBeCloseTo(full[i], 6));
            crowd.dispose();
        }
    });

    it("clearAround hides people in range and the latest call wins", () => {
        const crowd = buildCrowd(straightRows(10, 60), { density: 1 });
        const total = crowd.count;
        const center: [number, number, number] = [0, 2, 14];
        const hidden = crowd.clearAround(center, 5);
        expect(hidden).toBeGreaterThan(0);
        expect(crowd.visibleCount()).toBe(total - hidden);

        const arr = crowd.mesh.instanceMatrix.array;
        let zeroed = 0;
        for (let k = 0; k < total; k++) {
            if (arr[k * 16] === 0 && arr[k * 16 + 5] === 0) zeroed++;
        }
        expect(zeroed).toBe(hidden);

        // Moving the point restores the earlier area.
        crowd.clearAround([25, 2, 14], 3);
        const hiddenAgain = total - crowd.visibleCount();
        let zeroedAgain = 0;
        for (let k = 0; k < total; k++) {
            if (arr[k * 16] === 0 && arr[k * 16 + 5] === 0) zeroedAgain++;
        }
        expect(zeroedAgain).toBe(hiddenAgain);

        crowd.reset();
        expect(crowd.visibleCount()).toBe(total);
        expect(crowd.clearAround([1000, 0, 0], 5)).toBe(0);
        crowd.dispose();
    });

    it("faces down the rake, wherever the rows run", () => {
        // Rows rising toward +Z face -Z whichever way they were drawn.
        const forward = straightRows(4, 20);
        const backward = forward.map((r) => ({
            ...r,
            points: [...r.points].reverse(),
        }));
        for (const rows of [forward, backward]) {
            const crowd = buildCrowd(rows, { density: 1 });
            const arr = crowd.mesh.instanceMatrix.array;
            for (let k = 0; k < crowd.count; k++) {
                // The figure's +Z axis, in the matrix's third column.
                expect(arr[k * 16 + 10]).toBeLessThan(0);
            }
            crowd.dispose();
        }
    });

    it("draws everyone in one mesh, with no tiers beneath it", () => {
        for (const quality of ["high", "low"] as const) {
            const crowd = buildCrowd(straightRows(4, 20), {
                density: 1,
                quality,
            });
            expect(crowd.mesh.children).toHaveLength(0);
            crowd.dispose();
        }
    });

    it("does no per-frame work of its own", () => {
        const crowd = buildCrowd(straightRows(4, 20), { density: 1 });
        expect(crowd.mesh.onBeforeRender).toBe(
            Object3D.prototype.onBeforeRender,
        );
        crowd.dispose();
    });

    it("averages the crowd's clothes for the far drift", () => {
        const palette = { home: [0xff0000], away: [0], neutral: [0] };
        const crowd = buildCrowd(straightRows(2, 10), { density: 1, palette });
        const material = crowd.mesh.material as MeshStandardMaterial;
        const shader = {
            uniforms: {},
            vertexShader: "",
            fragmentShader: "",
        } as unknown as Parameters<typeof material.onBeforeCompile>[0];
        material.onBeforeCompile(shader, undefined as never);
        const mean = shader.uniforms.uCrowdMean.value as Color;
        expect(mean.r).toBeCloseTo(1, 5);
        expect(mean.g).toBeCloseTo(0, 5);
        crowd.dispose();
    });

    it("dims a card's legs, hair and skin with its shirt", () => {
        const crowd = buildCrowd(straightRows(2, 10), {
            density: 1,
            style: "people",
        });
        const material = crowd.mesh.material as MeshStandardMaterial;
        const shader = {
            uniforms: {},
            vertexShader: "",
            fragmentShader: "#include <color_fragment>",
        } as unknown as Parameters<typeof material.onBeforeCompile>[0];
        material.onBeforeCompile(shader, undefined as never);
        const body = shader.fragmentShader.split(
            "#include <color_fragment>",
        )[1];
        for (const part of ["vCardLegs", "vCardHair", "vCardSkin"]) {
            const uses = body.split(part).slice(1);
            expect(uses.length).toBeGreaterThan(0);
            for (const after of uses) expect(after).toMatch(/^ \* diffuse\b/);
        }
        crowd.dispose();
    });

    it("keeps its block within the triangle budget", () => {
        expect(triangles(crowdBlockGeometry())).toBeLessThanOrEqual(12);
    });

    it.each(["blocks", "people"] as const)(
        "clearAround from a seat also hides whoever blocks keepInView (%s)",
        (style) => {
            const rows = straightRows(10, 60);
            const keepInView = { minX: -10, maxX: 10, minZ: -5, maxZ: 9 };
            const crowd = buildCrowd(rows, {
                density: 1,
                style,
                keepInView,
            });
            const total = crowd.count;
            const arr = crowd.mesh.instanceMatrix.array;
            const zeroed = () => {
                const out: number[] = [];
                for (let k = 0; k < total; k++)
                    if (arr[k * 16] === 0 && arr[k * 16 + 5] === 0) out.push(k);
                return out;
            };
            // In the top row's seat: the people below, in front, block the floor.
            const eye: [number, number, number] = [0, 3.7 + 0.8, 17.2];
            const hidden = crowd.clearAround(eye, 1);
            expect(crowd.visibleCount()).toBe(total - hidden);
            const gone = zeroed();
            expect(gone.length).toBeGreaterThan(10);
            for (const k of gone) {
                // Everyone hidden sits between the eye and the floor's width
                // (or right by the eye, for the blocks).
                const x = arr[k * 16 + 12];
                const z = arr[k * 16 + 14];
                expect(z).toBeLessThan(eye[2]);
                expect(Math.abs(x)).toBeLessThan(10.5);
            }
            // The front row straight ahead is hidden; its far ends are not.
            const at = (x: number, z: number) => {
                let best = -1;
                let d = Infinity;
                for (let k = 0; k < total; k++) {
                    const dd =
                        (arr[k * 16 + 12] - x) ** 2 +
                        (arr[k * 16 + 14] - z) ** 2;
                    if (arr[k * 16 + 15] === 1 && dd < d) {
                        d = dd;
                        best = k;
                    }
                }
                return best;
            };
            const base = buildCrowd(rows, { density: 1, style });
            const barr = base.mesh.instanceMatrix.array;
            const index = (x: number, z: number) => {
                let best = -1;
                let d = Infinity;
                for (let k = 0; k < total; k++) {
                    const dd =
                        (barr[k * 16 + 12] - x) ** 2 +
                        (barr[k * 16 + 14] - z) ** 2;
                    if (dd < d) {
                        d = dd;
                        best = k;
                    }
                }
                return best;
            };
            expect(gone).toContain(index(0, 10));
            expect(gone).not.toContain(index(29, 10));
            expect(at(29, 10)).toBe(index(29, 10));

            // Orbiting out of the seat brings them back; the radius stays.
            crowd.follow([eye[0], eye[1] + 2, eye[2] + 2]);
            const back = zeroed();
            expect(back.length).toBeLessThan(gone.length);
            for (const k of back) {
                const dx = barr[k * 16 + 12] - eye[0];
                const dy = barr[k * 16 + 13] - eye[1];
                const dz = barr[k * 16 + 14] - eye[2];
                expect(Math.hypot(dx, dy, dz)).toBeLessThan(1);
            }
            let hiddenNear = 0;
            for (let k = 0; k < total; k++) {
                const dx = barr[k * 16 + 12] - eye[0];
                const dy = barr[k * 16 + 13] - eye[1];
                const dz = barr[k * 16 + 14] - eye[2];
                if (Math.hypot(dx, dy, dz) < 1) hiddenNear++;
            }
            expect(crowd.visibleCount()).toBe(total - hiddenNear);
            if (style === "blocks") expect(back.length).toBe(hiddenNear);
            else expect(back).toEqual([]);
            base.dispose();

            // The seat is the crowd's own copy: a caller may reuse its tuple.
            const spot: [number, number, number] = [...eye];
            crowd.clearAround(spot, 1);
            spot[0] = 25;
            crowd.follow([eye[0], eye[1] + 2, eye[2] + 2]);
            expect(crowd.visibleCount()).toBe(total - hiddenNear);

            // Up in the air, with nobody near: only the radius applies.
            crowd.clearAround([0, 50, 40], 1);
            expect(zeroed()).toEqual([]);
            expect(crowd.visibleCount()).toBe(total);
            crowd.clearAround(eye, 1);
            crowd.reset();
            expect(zeroed()).toEqual([]);
            expect(crowd.visibleCount()).toBe(total);
            crowd.dispose();
        },
    );

    it.each(["blocks", "people"] as const)(
        "a crossfade's two cameras each keep their own seats clear (%s)",
        (style) => {
            const crowd = buildCrowd(straightRows(10, 60), {
                density: 1,
                style,
                keepInView: { minX: -30, maxX: 30, minZ: -5, maxZ: 9 },
            });
            const out: [number, number, number] = [-20, 4.5, 17.2];
            const into: [number, number, number] = [20, 4.5, 17.2];
            crowd.clearAround(out, 5);
            const outgoing = drawnNow(crowd);
            const alone = crowd.visibleCount();

            const incoming = crowd.incoming();
            expect(crowd.incoming()).toBe(incoming);
            incoming.clearAround(into, 5);
            // The main view is still the outgoing camera's, each frame it follows
            crowd.follow(out);
            expect(drawnNow(crowd)).toEqual(outgoing);
            expect(crowd.visibleCount()).toBe(alone);

            crowd.drawFor("incoming");
            const faded = drawnNow(crowd);
            crowd.drawFor("main");
            expect(drawnNow(crowd)).toEqual(outgoing);

            // What the incoming camera showed is what its cut then shows
            crowd.clearAround(into, 5);
            expect(drawnNow(crowd)).toEqual(faded);
            expect(faded.all).not.toEqual(outgoing.all);
            expect(faded.all.size).toBe(crowd.visibleCount());
            crowd.dispose();
        },
    );

    it("keepClear does nothing until its point moves", () => {
        const crowd = buildCrowd(straightRows(10, 60), { density: 1 });
        const written = () => crowd.mesh.instanceMatrix.version;
        const start = written();
        crowd.keepClear(null, 5);
        expect(written()).toBe(start);
        crowd.keepClear([0, 2, 14], 5);
        const hidden = crowd.count - crowd.visibleCount();
        expect(hidden).toBeGreaterThan(0);
        const cleared = written();
        crowd.keepClear([0, 2, 14], 5);
        expect(written()).toBe(cleared);
        crowd.keepClear([1, 2, 14], 5);
        expect(written()).toBeGreaterThan(cleared);
        crowd.keepClear(null, 5);
        expect(crowd.visibleCount()).toBe(crowd.count);
        crowd.dispose();
    });

    it("clearAround keeps the matrix finite", () => {
        const crowd = buildCrowd(straightRows(4, 20), { density: 1 });
        crowd.clearAround([0, 1, 10], 100);
        expect(crowd.visibleCount()).toBe(0);
        for (const n of crowd.mesh.instanceMatrix.array) {
            expect(Number.isFinite(n)).toBe(true);
        }
        crowd.dispose();
    });

    it("disposes its geometry and material", () => {
        const crowd = buildCrowd(straightRows(2, 10));
        const geo = vi.spyOn(crowd.mesh.geometry, "dispose");
        const mat = vi.spyOn(
            crowd.mesh.material as { dispose(): void },
            "dispose",
        );
        crowd.dispose();
        expect(geo).toHaveBeenCalled();
        expect(mat).toHaveBeenCalled();
    });
});

describe("createSharedMaterials", () => {
    it("disposes everything it created", () => {
        const shared = createSharedMaterials();
        const extra = shared.std(0x123456);
        const spies = [shared.concrete, shared.glass, extra].map((m) =>
            vi.spyOn(m, "dispose"),
        );
        const geo = vi.spyOn(shared.unitBox, "dispose");
        shared.dispose();
        spies.forEach((s) => expect(s).toHaveBeenCalled());
        expect(geo).toHaveBeenCalled();
    });
});

describe("presets cover the contract", () => {
    it("accepts every LightingPreset", () => {
        const env = createEnvironment();
        for (const id of LIGHTING_PRESET_IDS as LightingPreset[]) {
            expect(() => env.setLighting(id)).not.toThrow();
        }
        env.dispose();
    });
});
