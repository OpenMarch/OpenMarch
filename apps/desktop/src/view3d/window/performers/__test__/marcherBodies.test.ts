// @vitest-environment node
// cspell:words Interpolant
import { describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import type { BufferGeometry, SkinnedMesh } from "three";
import type * as THREE from "three";
import { MeshStandardMaterial } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    bassOptions,
    sectionUniform,
    type BodyType,
} from "@/view3d/core/marchers/looks";
import type { LoadedBody } from "../marchers/marcherAssets";
import { defaultPerformerBody } from "@/view3d/core/marchers/looks";
import { STAND_Y } from "../performerData";
import { mirrorRow } from "@/view3d/core/marchers/planner";
import {
    MarcherBodies,
    GLOVE_LINE,
    NO_HOLD,
    bakeForBodies,
    bareHands,
    clipForBake,
    clipsToLoad,
    slotHoldId,
    visibleIndex,
} from "../marchers/marcherBodies";
import { hornRowSpec } from "../marchers/hornRows";
import { platformRig } from "../marchers/platformClip";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";
import { bakeImage, readBone } from "@/view3d/render/bakeFormat";
import type { ChannelBake } from "@/view3d/render/channelBake";

/** Every bone of bake row `row`, one matrix after another. */
function bakeRow(bake: ChannelBake, row: number): Float32Array {
    const img = bakeImage(bake);
    const out = new Float32Array(bake.bones * 16);
    for (let b = 0; b < bake.bones; b++)
        out.set(readBone(img, bake.bones, row, b), b * 16);
    return out;
}

async function body(): Promise<BufferGeometry> {
    const b = fs.readFileSync(
        path.resolve(
            __dirname,
            "../../../assets/om-pose/bodies/neutral-average.glb",
        ),
    );
    const gltf = await new GLTFLoader().parseAsync(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        "",
    );
    let geo: BufferGeometry | null = null;
    gltf.scene.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh) geo = (o as SkinnedMesh).geometry;
    });
    return geo!;
}

async function loadedBodies() {
    const b = fs.readFileSync(
        path.resolve(
            __dirname,
            "../../../assets/om-pose/bodies/neutral-average.glb",
        ),
    );
    const gltf = await new GLTFLoader().parseAsync(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        "",
    );
    let mesh: SkinnedMesh | null = null;
    gltf.scene.traverse((o) => {
        if ((o as SkinnedMesh).isSkinnedMesh) mesh = o as SkinnedMesh;
    });
    return new Map([
        ["neutral-average", { scene: gltf.scene, mesh: mesh! }],
    ]) as Map<BodyType, LoadedBody>;
}

const skeletonOf = (bodies: Map<BodyType, LoadedBody>) =>
    bodies.values().next().value!.mesh.skeleton;

async function allClips() {
    const b = fs.readFileSync(
        path.resolve(__dirname, "../../../assets/om-pose/clips/clips-h100.glb"),
    );
    const gltf = await new GLTFLoader().parseAsync(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        "",
    );
    return new Map(restoreStillPose(gltf.animations).map((c) => [c.name, c]));
}

async function clip8to5() {
    const b = fs.readFileSync(
        path.resolve(__dirname, "../../../assets/om-pose/clips/clips-h100.glb"),
    );
    const gltf = await new GLTFLoader().parseAsync(
        b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
        "",
    );
    return restoreStillPose(gltf.animations).find((c) => c.name === "8to5")!;
}

describe("rows per channel", () => {
    it("names each slot's hold, or none for a performer who carries nothing", () => {
        expect(slotHoldId(sectionUniform("Trumpet", "carry"))).toBe(
            "trumpet:carry",
        );
        expect(slotHoldId(sectionUniform("Drum Major"))).toBe(NO_HOLD);
    });

    it("bakes a clip once as a Feet row, and each hold once as a Horn row", async () => {
        const bodies = await loadedBodies();
        const clip = await clip8to5();
        const skeleton = skeletonOf(bodies);
        const bake = bakeForBodies(bodies, { "8to5": clip }, "left", [
            hornRowSpec("hold:trumpet:up", skeleton)!,
            hornRowSpec("hold:trumpet:carry", skeleton)!,
        ]);
        expect(Object.keys(bake.rows).sort()).toEqual([
            "8to5",
            "hold:trumpet:carry",
            "hold:trumpet:up",
        ]);
        expect(bake.rows["8to5"].channel).toBe("feet");
        expect(bake.rows["hold:trumpet:up"]).toMatchObject({
            channel: "horn",
            frames: 1,
        });
    });
});

describe("baking only the rows marchers play", () => {
    it("skips Feet clips no marcher plays", async () => {
        const bodies = await loadedBodies();
        const clip = await clip8to5();
        const bake = bakeForBodies(
            bodies,
            { "8to5": clip, attention: clip },
            "left",
            [],
            new Set(["attention"]),
        );
        expect(Object.keys(bake.rows)).toEqual(["attention"]);
    });
});

describe("horns as their own meshes", () => {
    async function trumpetAndDrumMajor(quality: "high" | "low") {
        const bodies = await loadedBodies();
        const clip = await clip8to5();
        const bake = bakeForBodies(bodies, { "8to5": clip }, "left", [
            hornRowSpec("hold:trumpet:up", skeletonOf(bodies))!,
        ]);
        const looks = [
            {
                body: {
                    ...defaultPerformerBody(1),
                    bodyType: "neutral-average" as const,
                },
                uniform: sectionUniform("Trumpet"),
            },
            {
                body: {
                    ...defaultPerformerBody(2),
                    bodyType: "neutral-average" as const,
                },
                uniform: sectionUniform("Drum Major"),
            },
        ];
        return { bake, set: new MarcherBodies(bodies, bake, looks, quality) };
    }

    it("draws both in one body mesh (they differ only in the horn), plus a metallic horn mesh and a plume mesh", async () => {
        const { set } = await trumpetAndDrumMajor("high");
        const bodiesMeshes = set.group.children.filter((o) =>
            o.name.startsWith("view3d-marchers-"),
        );
        const horns = set.group.children.filter((o) =>
            o.name.startsWith("view3d-horn-"),
        ) as THREE.InstancedMesh[];
        expect(bodiesMeshes.length).toBe(1);
        // one instrument group for the trumpet look: full and low detail
        expect(horns.length).toBe(2);
        // the body, the two horn tiers and the plumes
        expect(set.drawCalls).toBe(4);
        const horn = horns.find((h) => h.name.endsWith("-high"))!;
        expect(horn.geometry.getAttribute("color")).toBeDefined();
        expect(horn.geometry.index!.count / 3).toBeGreaterThan(8000);
        const m = horn.material as THREE.MeshStandardMaterial;
        expect(m.metalness).toBeGreaterThan(0.9);
        expect(m.vertexColors).toBe(true);
        expect(m.flatShading).toBe(false);
        set.dispose();
    });

    it("draws every marcher solid: the 3D View never draws Following marchers dashed", async () => {
        // The editor's field draws a marcher with no coordinate of its own on
        // the count dashed (#300); the 3D View shows the performance (#302)
        const { set } = await trumpetAndDrumMajor("high");
        const meshes = set.group.children.filter(
            (o) =>
                o.name.startsWith("view3d-marchers-") ||
                o.name.startsWith("view3d-horn-"),
        ) as THREE.InstancedMesh[];
        expect(meshes.length).toBeGreaterThan(0);
        for (const mesh of meshes) {
            const material = mesh.material as THREE.Material;
            expect(material.transparent).toBe(false);
            expect(material.opacity).toBe(1);
        }
        set.dispose();
    });

    it("keeps the body mesh free of horn and plume triangles", async () => {
        const { set } = await trumpetAndDrumMajor("high");
        const bodiesMeshes = set.group.children.filter((o) =>
            o.name.startsWith("view3d-marchers-"),
        ) as THREE.InstancedMesh[];
        for (const m of bodiesMeshes)
            // 1,256 visible less the body's own 24-triangle plume
            expect(m.geometry.index!.count / 3).toBe(1232);
        set.dispose();
    });

    it("gives the low tier a horn too, at low detail", async () => {
        const { set } = await trumpetAndDrumMajor("low");
        const horns = set.group.children.filter((o) =>
            o.name.startsWith("view3d-horn-"),
        ) as THREE.InstancedMesh[];
        expect(horns.length).toBe(1);
        expect(horns[0].geometry.index!.count / 3).toBeLessThan(3500);
        expect(set.drawCalls).toBe(3); // one block mesh (the bodies match), the horn and the plumes
        set.dispose();
    });

    it("draws the low tier from the one body it loads, whoever wears another", async () => {
        // The window loads a single body when every marcher is a block
        // (`neededBodies` in `Performers.tsx`), whatever body each one has
        const bodies = await loadedBodies();
        const bake = bakeForBodies(
            bodies,
            { "8to5": await clip8to5() },
            "left",
        );
        const looks = ["Trumpet", "Color Guard"].map((section, i) => ({
            body: {
                ...defaultPerformerBody(i + 1),
                bodyType: "masculine-slim" as const,
            },
            uniform: sectionUniform(section),
        }));
        expect(bodies.has("masculine-slim")).toBe(false);
        const set = new MarcherBodies(bodies, bake, looks, "low");
        expect(
            set.group.children.some((o) =>
                o.name.startsWith("view3d-marchers-"),
            ),
        ).toBe(true);
        set.dispose();
    });

    it("skins the body and the horn from the same slot's composed bones", async () => {
        const { set, bake } = await trumpetAndDrumMajor("high");
        const row = bake.rows["8to5"];
        set.setClip(0, { row, phase: -3, rate: 1, legYaw: 0.1 });
        // the instruments pack their instances when a frame is written: the
        // trumpet at 5 m from the camera lands first in the full-detail mesh
        set.writeFrame(
            Float32Array.from([5, 0, 8, 0]),
            new Float32Array(2),
            Uint8Array.from([1, 1]),
            0,
            [0, 2, 0],
        );
        // one body mesh for both: their uniforms draw alike on the body
        const body = set.group.children.find(
            (o) => o.name === "view3d-marchers-neutral-average",
        ) as THREE.InstancedMesh;
        const horn = set.group.children.find((o) =>
            o.name.endsWith("-high"),
        ) as THREE.InstancedMesh;
        const slotOf = (m: THREE.InstancedMesh, i: number) =>
            (m.geometry.getAttribute("aSlot") as THREE.BufferAttribute).getX(i);
        // the trumpet is slot 0 in the body mesh and its horn; the drum major slot 1
        expect(slotOf(horn, 0)).toBe(0);
        expect([slotOf(body, 0), slotOf(body, 1)]).toEqual([0, 1]);
        // the clip went into slot 0's Feet state
        expect(Array.from(set.composer.state.subarray(0, 4))).toEqual([
            row.row,
            row.frames,
            row.counts,
            -3,
        ]);
        set.dispose();
    });

    it("raises a lifted slot's body, horn and contact shadow onto its platform", async () => {
        const { set } = await trumpetAndDrumMajor("high");
        set.writeFrame(
            Float32Array.from([5, 0, 8, 0]),
            new Float32Array(2),
            Uint8Array.from([1, 1]),
            0,
            [0, 2, 0],
            null,
            Float32Array.from([0.6, 0]),
        );
        const meshY = (m: THREE.InstancedMesh, i: number) =>
            m.instanceMatrix.array[i * 16 + 13];
        const body = set.group.children.find(
            (o) => o.name === "view3d-marchers-neutral-average",
        ) as THREE.InstancedMesh;
        const horn = set.group.children.find(
            (o) =>
                o.name.startsWith("view3d-horn-") && o.name.endsWith("-high"),
        ) as THREE.InstancedMesh;
        const discs = set.group.children.find(
            (o) => o.name === "view3d-marcher-contact",
        ) as THREE.InstancedMesh;
        expect(meshY(body, 0)).toBeCloseTo(STAND_Y + 0.6, 6);
        expect(meshY(body, 1)).toBeCloseTo(STAND_Y, 6);
        expect(meshY(horn, 0)).toBeCloseTo(STAND_Y + 0.6, 6);
        expect(meshY(discs, 0) - meshY(discs, 1)).toBeCloseTo(0.6, 6);
        set.dispose();
    });

    it("composes on the CPU without float render targets, once per new count", async () => {
        const { set } = await trumpetAndDrumMajor("high");
        const gl = {
            capabilities: { isWebGL2: true },
            extensions: { has: () => false },
        } as unknown as THREE.WebGLRenderer;
        const frame = (count: number) =>
            set.writeFrame(
                new Float32Array(4),
                new Float32Array(2),
                Uint8Array.from([1, 1]),
                count,
            );
        frame(7);
        set.compose(gl);
        expect(set.composer.mode).toBe("cpu");
        const texture = set.composer.uniform.value!;
        const v = texture.version;
        set.compose(gl); // the same count, nothing new: no upload
        expect(texture.version).toBe(v);
        frame(7.5);
        set.compose(gl);
        expect(texture.version).toBe(v + 1);
        set.dispose();
    });

    it("disposes the horn geometry and material with the set", async () => {
        const { set } = await trumpetAndDrumMajor("high");
        const horns = set.group.children.filter((o) =>
            o.name.startsWith("view3d-horn-"),
        ) as THREE.InstancedMesh[];
        expect(horns.length).toBe(2);
        const geometryDisposes = horns.map((h) =>
            vi.spyOn(h.geometry, "dispose"),
        );
        // one material shared by every instrument mesh
        const materialDispose = vi.spyOn(
            horns[0].material as THREE.Material,
            "dispose",
        );
        set.dispose();
        for (const d of geometryDisposes) expect(d).toHaveBeenCalledTimes(1);
        expect(materialDispose).toHaveBeenCalledTimes(1);
    });

    it("draws looks that differ only in what they carry in one body mesh", async () => {
        const bodies = await loadedBodies();
        const bake = bakeForBodies(bodies, { "8to5": await clip8to5() });
        const slot = (id: number, section: string, hold: "up" | "carry") => ({
            body: {
                ...defaultPerformerBody(id),
                bodyType: "neutral-average" as const,
            },
            uniform: sectionUniform(section, hold),
        });
        const set = new MarcherBodies(
            bodies,
            bake,
            [
                slot(1, "Trumpet", "up"),
                slot(2, "Trumpet", "carry"),
                slot(3, "Snare Drum", "up"),
            ],
            "high",
        );
        const bodyMeshes = set.group.children.filter((o) =>
            o.name.startsWith("view3d-marchers-"),
        );
        expect(bodyMeshes.length).toBe(1);
        set.dispose();
    });

    it("gives a drum-major-only set no horn: the body and the plume", async () => {
        const bodies = await loadedBodies();
        const clip = await clip8to5();
        const bake = bakeForBodies(bodies, { "8to5": clip });
        const set = new MarcherBodies(
            bodies,
            bake,
            [
                {
                    body: {
                        ...defaultPerformerBody(2),
                        bodyType: "neutral-average" as const,
                    },
                    uniform: sectionUniform("Drum Major"),
                },
            ],
            "high",
        );
        expect(set.drawCalls).toBe(2);
        expect(
            set.group.children.some((o) => o.name.startsWith("view3d-horn-")),
        ).toBe(false);
        set.dispose();
    });
});

describe("bass drum sizes", () => {
    it("draws each bass drum at its marcher's size", async () => {
        const bodies = await loadedBodies();
        const clip = await clip8to5();
        const bake = bakeForBodies(bodies, { "8to5": clip });
        const sizes = bassOptions([1, 2], ["Bass Drum", "Bass Drum"]);
        const looks = [0, 1].map((i) => ({
            body: {
                ...defaultPerformerBody(i + 1),
                bodyType: "neutral-average" as const,
            },
            uniform: sectionUniform("Bass Drum", "up", sizes[i]),
        }));
        const set = new MarcherBodies(bodies, bake, looks, "high");
        const horns = set.group.children.filter(
            (o) =>
                o.name.startsWith("view3d-horn-") && o.name.endsWith("-high"),
        ) as THREE.InstancedMesh[];
        expect(horns.length).toBe(2);
        // the drum shell alone: in the bind pose the mallets hang at the
        // sides and would dominate a whole-mesh bounding box
        const extent = (m: THREE.InstancedMesh) => {
            const pos = m.geometry.getAttribute("position");
            const part = m.geometry.getAttribute("_part");
            const lo = [Infinity, Infinity, Infinity];
            const hi = [-Infinity, -Infinity, -Infinity];
            for (let i = 0; i < pos.count; i++) {
                if (Math.round(part.getX(i)) !== 19) continue;
                const v = [pos.getX(i), pos.getY(i), pos.getZ(i)];
                for (let k = 0; k < 3; k++) {
                    lo[k] = Math.min(lo[k], v[k]);
                    hi[k] = Math.max(hi[k], v[k]);
                }
            }
            return Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]);
        };
        const [a, b] = horns.map(extent).sort((p, q) => p - q);
        // 18 in against 32 in: the larger drum is about 0.36 m bigger across
        expect(b - a).toBeGreaterThan(0.25);
        set.dispose();
    });
});

describe("stepping off on the right foot", () => {
    it("loads the mirrored partner of every clip the show plays", () => {
        expect(clipsToLoad(["8to5", "slideL8to5"], "left")).toEqual([
            "8to5",
            "slideL8to5",
        ]);
        expect(clipsToLoad(["8to5", "slideL8to5"], "right").sort()).toEqual([
            "8to5",
            "slideL8to5",
            "slideR8to5",
        ]);
    });

    it("bakes each row from its mirrored partner", async () => {
        const bodies = await loadedBodies();
        const all = await allClips();
        const clips = {
            "8to5": all.get("8to5")!,
            slideL8to5: all.get("slideL8to5")!,
            slideR8to5: all.get("slideR8to5")!,
        };
        const left = bakeForBodies(bodies, clips, "left");
        const right = bakeForBodies(bodies, clips, "right");
        expect(Object.keys(right.rows).sort()).toEqual(
            Object.keys(left.rows).sort(),
        );
        // a mirrored forward march is not the same bake as the original (the feet swap)
        const row = right.rows["8to5"].row;
        const a = bakeRow(left, row);
        const b = bakeRow(right, row);
        let differs = 0;
        for (let i = 0; i < a.length; i++)
            if (Math.abs(a[i] - b[i]) > 1e-6) differs++;
        expect(differs).toBeGreaterThan(0);
    });

    it("loads the partner of a row a right-foot move plays", () => {
        expect(
            clipsToLoad(["8to5", mirrorRow("slideL8to5")], "left").sort(),
        ).toEqual(["8to5", mirrorRow("slideL8to5"), "slideR8to5"].sort());
    });

    it("bakes a right-foot move's row as the right-foot bake of its clip", async () => {
        const bodies = await loadedBodies();
        const all = await allClips();
        const slideL = all.get("slideL8to5")!;
        const slideR = all.get("slideR8to5")!;
        const perRow = bakeForBodies(
            bodies,
            {
                slideL8to5: slideL,
                slideR8to5: slideR,
                [mirrorRow("slideL8to5")]: slideL,
            },
            "left",
        );
        const whole = bakeForBodies(
            bodies,
            { slideL8to5: slideL, slideR8to5: slideR },
            "right",
        );
        const rowData = (bake: typeof whole, name: string) =>
            Array.from(bakeRow(bake, bake.rows[name].row));
        expect(rowData(perRow, mirrorRow("slideL8to5"))).toEqual(
            rowData(whole, "slideL8to5"),
        );
        // and the plain row is left alone
        expect(rowData(perRow, "slideL8to5")).not.toEqual(
            rowData(whole, "slideL8to5"),
        );
    });

    it("refuses a right-foot bake when a mirrored partner is missing", async () => {
        const bodies = await loadedBodies();
        const all = await allClips();
        expect(() =>
            bakeForBodies(
                bodies,
                { slideL8to5: all.get("slideL8to5")! },
                "right",
            ),
        ).toThrow(/slideR8to5/);
    });
});

describe("bare hands", () => {
    /** Runs a material's shader patch on a stand-in fragment shader. */
    function compiledFragment(m: THREE.Material): string {
        const shader = {
            uniforms: {},
            vertexShader: "#include <begin_vertex>",
            fragmentShader: `vec3 uniformColor() {\n  ${GLOVE_LINE}\n}`,
        };
        m.onBeforeCompile(
            shader as unknown as THREE.WebGLProgramParametersWithUniforms,
            undefined as unknown as THREE.WebGLRenderer,
        );
        return shader.fragmentShader;
    }

    it("gives the hands the instance's skin tone and its own program", async () => {
        const bodies = await loadedBodies();
        const clip = await clip8to5();
        const bake = bakeForBodies(bodies, { "8to5": clip });
        const look = (id: number, section: string) => ({
            body: {
                ...defaultPerformerBody(id),
                bodyType: "neutral-average" as const,
            },
            uniform: sectionUniform(section),
        });
        const set = new MarcherBodies(
            bodies,
            bake,
            [look(1, "Dancer"), look(2, "Drum Major")],
            "high",
        );
        const materials = set.group.children
            .filter((o) => o.name.startsWith("view3d-marchers-"))
            .map((o) => (o as THREE.InstancedMesh).material as THREE.Material);
        expect(materials.length).toBe(2);
        const bare = (m: THREE.Material) =>
            m.customProgramCacheKey().includes("bare-hands");
        // only the guard look (Dancer) goes without gloves
        const guard = materials.find(bare)!;
        const band = materials.find((m) => !bare(m))!;
        expect(guard).toBeDefined();
        expect(band).toBeDefined();
        expect(guard).not.toBe(band);
        expect(compiledFragment(guard)).toContain(
            "if (part == 5) return vSkinTone;",
        );
        expect(compiledFragment(band)).toContain(GLOVE_LINE);
        set.dispose();
    });

    it("leaves gloved looks alone", () => {
        const m = new MeshStandardMaterial();
        m.onBeforeCompile = (shader) => {
            shader.fragmentShader += "\n// base";
        };
        bareHands(m);
        const out = compiledFragment(m);
        expect(out).toContain("vSkinTone");
        expect(out).toContain("// base");
        expect(m.customProgramCacheKey()).toContain("bare-hands");
    });
});

describe("part-filtered index", () => {
    it("draws only the parts a look wears", async () => {
        const geo = await body();
        expect(geo.index!.count / 3).toBe(1796);
        const triangles = (section: string) =>
            visibleIndex(geo, sectionUniform(section))!.count / 3;
        // no aussie hat (64), no cape (116), no placeholder instruments (360)
        expect(triangles("Trumpet")).toBe(1256);
        // no instrument at all (360)
        expect(triangles("Flute")).toBe(1256);
        // and no shako (80)
        expect(triangles("Color Guard")).toBe(1176);
    });

    it("keeps whole triangles of visible parts only", async () => {
        const geo = await body();
        const part = geo.getAttribute("_part");
        const index = visibleIndex(geo, sectionUniform("Mellophone"))!;
        const parts = new Set<number>();
        for (let i = 0; i < index.count; i++)
            parts.add(Math.round(part.getX(index.getX(i))));
        expect([...parts].sort((a, b) => a - b)).toEqual([
            0, 1, 2, 3, 4, 5, 6, 7, 8, 9,
        ]);
    });
});

describe("the clips the bake plays", () => {
    it("puts backward marching and closes on the platform of the foot, and leaves forward marching flat", async () => {
        const bodies = await loadedBodies();
        const skeleton = bodies.values().next().value!.mesh.skeleton;
        const c = fs.readFileSync(
            path.resolve(
                __dirname,
                "../../../assets/om-pose/clips/clips-h100.glb",
            ),
        );
        const gltf = await new GLTFLoader().parseAsync(
            c.buffer.slice(c.byteOffset, c.byteOffset + c.byteLength),
            "",
        );
        const clips = Object.fromEntries(
            restoreStillPose(gltf.animations)
                .filter((a) =>
                    ["8to5", "back8to5", "halt_8to5"].includes(a.name),
                )
                .map((a) => [a.name, a]),
        );
        const rig = platformRig(skeleton);
        const rootY = (clip: THREE.AnimationClip) => {
            const t = clip.tracks.find((x) => x.name === "root.position")!;
            const sampler = (
                t as unknown as { createInterpolant(): THREE.Interpolant }
            ).createInterpolant();
            return sampler.evaluate(clip.duration / 2)[1];
        };
        for (const name of ["back8to5", "halt_8to5"]) {
            const baked = clipForBake(name, clips, "left", rig);
            expect(rootY(baked) - rootY(clips[name])).toBeGreaterThan(0.01);
        }
        expect(clipForBake("8to5", clips, "left", rig)).toBe(clips["8to5"]);
        // a prep row (loaded under its own name from the base clip) rises
        // only around its landing, at loop time 1 of 2: halfway through
        const prep = { ...clips, "8to5~prep1": clips["8to5"] };
        const baked = clipForBake("8to5~prep1", prep, "left", rig);
        const rootAt = (clip: THREE.AnimationClip, u: number) => {
            const t = clip.tracks.find((x) => x.name === "root.position")!;
            const sampler = (
                t as unknown as { createInterpolant(): THREE.Interpolant }
            ).createInterpolant();
            return sampler.evaluate(clip.duration * u)[1];
        };
        expect(rootAt(baked, 0.5) - rootAt(clips["8to5"], 0.5)).toBeGreaterThan(
            0.01,
        );
        expect(
            Math.abs(rootAt(baked, 0.05) - rootAt(clips["8to5"], 0.05)),
        ).toBeLessThan(1e-6);
    });
});
