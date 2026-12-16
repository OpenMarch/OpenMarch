// @vitest-environment node
/**
 * Performance benchmarks for 3D View motion planning and live-change baking.
 * Skipped in normal test runs; run with `OM_BENCH=1 pnpm exec vitest run src/view3d/core/marchers/__test__/planner.bench.test.ts`.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { fakeShowPositions, type Track } from "@/view3d/__test__/fakePositions";
import { buildCountClock } from "../countClock";
import { HEIGHT_CLASSES, type BodyType, type HeightClass } from "../looks";
import { planMarcher, plannedClips, type LiveChangeRequest } from "../planner";
import { fillMirrorTravel } from "@/view3d/window/performers/marchers/fillMirrorTravel";
import {
    compileWindowCues,
    planShow,
} from "@/view3d/window/performers/marchers/marcherMotion";
import {
    LiveChanges,
    liveName,
} from "@/view3d/window/performers/marchers/liveChange";
import { ClipSet } from "@/view3d/window/performers/marchers/useMarcherBodies";
import {
    bakeForBodies,
    clipsToLoad,
} from "@/view3d/window/performers/marchers/marcherBodies";
import { restoreStillPose } from "@/view3d/window/performers/marchers/stillPose";
import { prepBase } from "@/view3d/window/performers/marchers/platformClip";
import { plainRow } from "../planner";
import type { LoadedBody } from "@/view3d/window/performers/marchers/marcherAssets";

const ASSETS = path.resolve(__dirname, "../../../assets/om-pose");
const FIVE_YARDS = 4.572;
const STEP_6_TO_5 = FIVE_YARDS / 6;

function readManifest(rel: string): ManifestClip[] {
    return (
        JSON.parse(fs.readFileSync(path.join(ASSETS, rel), "utf8")) as {
            clips: ManifestClip[];
        }
    ).clips;
}

function parseGltf(rel: string) {
    return new Promise<{
        scene: THREE.Group;
        animations: THREE.AnimationClip[];
    }>((resolve, reject) => {
        const b = fs.readFileSync(path.join(ASSETS, rel));
        new GLTFLoader().parse(
            b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
            "",
            resolve as never,
            reject,
        );
    });
}

/**
 * Generates positions for `counts` counts with a direction change every 4 counts
 * at `stepM` meters per count, cycling through directions so marchers hit varied turns.
 */
function buildTurningDrill(
    counts: number,
    stepM: number,
    seed: number,
    angles: readonly number[],
): Float64Array {
    const pos = new Float64Array((counts + 1) * 2);
    let x = ((seed % 20) - 10) * 1.5;
    let z = (Math.floor(seed / 20) - 5) * 1.5;
    pos[0] = x;
    pos[1] = z;
    for (let k = 0; k < counts; k++) {
        const seg = Math.floor(k / 4);
        const angle = angles[(seg + seed) % angles.length];
        x += Math.sin(angle) * stepM;
        z += Math.cos(angle) * stepM;
        pos[(k + 1) * 2] = x;
        pos[(k + 1) * 2 + 1] = z;
    }
    return pos;
}

/** Stub live change provider that caches built entries at the end of `manifest`, matching LiveChanges. */
function makeStubLiveChange(manifest: { clips: ManifestClip[] }) {
    const cache = new Map<
        string,
        { name: string; residual: [number, number] }
    >();
    return (r: LiveChangeRequest) => {
        const key = liveName(r);
        const have = cache.get(key);
        if (have) return have;
        const entry: ManifestClip = {
            name: key,
            base: key,
            height: 1,
            step_m: 0,
            loop: false,
            root_x: Array.from({ length: 31 }, (_, i) => (i / 30) * 0.5),
            root_z: Array.from({ length: 31 }, (_, i) => (i / 30) * 0.5),
            live: true,
        };
        manifest.clips.push(entry);
        const res = { name: key, residual: [0, 0] as [number, number] };
        cache.set(key, res);
        return res;
    };
}

describe.skipIf(process.env.OM_BENCH !== "1")(
    "3D View motion planning benchmarks",
    () => {
        const MARCHERS = 200;
        const COUNTS = 400;
        const WIND_ANGLES = [
            0,
            Math.PI / 2,
            Math.PI,
            -Math.PI / 2,
            Math.PI / 4,
            -Math.PI / 4,
        ];
        const CRAB_ANGLES = [
            Math.PI / 2,
            -Math.PI / 2,
            Math.PI / 3,
            (-2 * Math.PI) / 3,
            (2 * Math.PI) / 3,
            -Math.PI / 3,
        ];
        const bpm = new Float64Array(COUNTS).fill(120);
        const windPositions = Array.from({ length: MARCHERS }, (_, i) =>
            buildTurningDrill(COUNTS, STEP_6_TO_5, i, WIND_ANGLES),
        );
        const crabPositions = Array.from({ length: MARCHERS }, (_, i) =>
            buildTurningDrill(COUNTS, STEP_6_TO_5, i, CRAB_ANGLES),
        );
        const heights: HeightClass[] = Array.from(
            { length: MARCHERS },
            (_, i) => HEIGHT_CLASSES[i % HEIGHT_CLASSES.length],
        );

        const mainClips = readManifest("manifest.json");
        const turnsClips = (
            fillMirrorTravel({
                clips: readManifest("turns/manifest.json"),
            }) as { clips: ManifestClip[] }
        ).clips;
        const crabClips = readManifest("crab/manifest.json");

        it("benchmarks winds on main manifest (200 marchers x 400 counts, 6-to-5)", () => {
            const manifest: Manifest = { clips: [...mainClips] };
            const t0 = performance.now();
            let totalEvents = 0;
            for (let i = 0; i < MARCHERS; i++) {
                const plan = planMarcher({
                    manifest,
                    heightClass: heights[i],
                    heading: 0,
                    positions: windPositions[i],
                    bpm,
                });
                totalEvents += plan.events.length;
            }
            const ms = performance.now() - t0;
            // eslint-disable-next-line no-console
            console.log(
                `[BENCH] winds-main: ${ms.toFixed(1)} ms (${totalEvents} events)`,
            );
            expect(totalEvents).toBeGreaterThan(0);
        });

        it("benchmarks winds + turns manifest (200 marchers x 400 counts, 6-to-5)", () => {
            const manifest: Manifest = {
                clips: [...mainClips, ...turnsClips],
            };
            const t0 = performance.now();
            let totalEvents = 0;
            for (let i = 0; i < MARCHERS; i++) {
                const plan = planMarcher({
                    manifest,
                    heightClass: heights[i],
                    heading: 0,
                    positions: windPositions[i],
                    bpm,
                });
                totalEvents += plan.events.length;
            }
            const ms = performance.now() - t0;
            // eslint-disable-next-line no-console
            console.log(
                `[BENCH] winds+turns: ${ms.toFixed(1)} ms (${totalEvents} events)`,
            );
            expect(totalEvents).toBeGreaterThan(0);
        });

        it("benchmarks drums crabbing with live changes (200 marchers x 400 counts, 6-to-5)", () => {
            const manifest: { clips: ManifestClip[] } = {
                clips: [...mainClips, ...turnsClips, ...crabClips],
            };
            const liveChange = makeStubLiveChange(manifest);
            const t0 = performance.now();
            let totalEvents = 0;
            for (let i = 0; i < MARCHERS; i++) {
                const plan = planMarcher({
                    manifest,
                    heightClass: heights[i],
                    heading: 0,
                    positions: crabPositions[i],
                    bpm,
                    crab: true,
                    liveChange,
                });
                totalEvents += plan.events.length;
            }
            const ms = performance.now() - t0;
            // eslint-disable-next-line no-console
            console.log(
                `[BENCH] drums-crab-live: ${ms.toFixed(1)} ms (${totalEvents} events, manifest=${manifest.clips.length})`,
            );
            expect(totalEvents).toBeGreaterThan(0);
        });

        it("benchmarks full planShow + incremental replan (200 marchers x 400 counts)", () => {
            const manifest: { clips: ManifestClip[] } = {
                clips: [...mainClips, ...turnsClips, ...crabClips],
            };
            const liveChange = makeStubLiveChange(manifest);
            const fp =
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
            const beats = Array.from({ length: COUNTS }, (_, k) => ({
                id: k + 1,
                timestamp: k * 0.5,
                duration: 0.5,
            }));
            const clock = buildCountClock(beats);
            const ids = Array.from({ length: MARCHERS }, (_, i) => i + 1);
            const marchers = ids.map((id, i) => ({
                id,
                section: i < 150 ? "Trumpet" : "Snare",
            }));
            const crabs = ids.map((_, i) => i >= 150);
            const pxPerMeter = fp.pixelsPerStep / (fp.stepSizeInches * 0.0254);
            const trackOf = (pos: Float64Array): Track => {
                return (ms) => {
                    const c = Math.min(
                        Math.max(Math.round(ms / 500), 0),
                        COUNTS,
                    );
                    return {
                        x:
                            fp.centerFrontPoint.xPixels +
                            pos[c * 2] * pxPerMeter,
                        y:
                            fp.centerFrontPoint.yPixels +
                            pos[c * 2 + 1] * pxPerMeter,
                    };
                };
            };
            const showPositions = fakeShowPositions(
                new Map(
                    ids.map((id, i) => [
                        id,
                        trackOf(i < 150 ? windPositions[i] : crabPositions[i]),
                    ]),
                ),
            );
            const cues = compileWindowCues(marchers, beats, "left");

            const t0 = performance.now();
            const first = planShow(
                ids,
                showPositions,
                heights,
                clock,
                fp,
                manifest,
                cues,
                null,
                null,
                crabs,
                null,
                liveChange,
            );
            const msFull = performance.now() - t0;

            // planned once (fork #1682): the same inputs again reuse every plan
            const t1 = performance.now();
            const replan = planShow(
                ids,
                showPositions,
                heights,
                clock,
                fp,
                manifest,
                cues,
                first,
                null,
                crabs,
                null,
                liveChange,
            );
            const msReplan = performance.now() - t1;
            // eslint-disable-next-line no-console
            console.log(
                `[BENCH] planShow-full: ${msFull.toFixed(1)} ms (replanned=${first.replanned}), planShow-same-inputs: ${msReplan.toFixed(1)} ms (replanned=${replan.replanned})`,
            );
            expect(first.replanned).toBe(MARCHERS);
            expect(replan.replanned).toBe(0);
        });

        it("benchmarks the right-foot live-change path: plan, bake, then build each change", async () => {
            const body = await parseGltf("bodies/neutral-average.glb");
            let mesh: THREE.SkinnedMesh | null = null;
            body.scene.traverse((o) => {
                if ((o as THREE.SkinnedMesh).isSkinnedMesh)
                    mesh = o as THREE.SkinnedMesh;
            });
            const clips = [
                ...restoreStillPose(
                    (await parseGltf("clips/clips-h100.glb")).animations,
                ),
                ...restoreStillPose(
                    (await parseGltf("crab/clips-h100.glb")).animations,
                ),
            ];
            const manifest: Manifest = {
                clips: [...mainClips, ...crabClips],
            };
            const clipSet = new ClipSet(clips, manifest);
            const live = new LiveChanges(body.scene, clipSet, manifest);
            clipSet.resolve = live.clipFor;

            // 6-to-5 crabbing with several direction changes on the right foot
            const counts = 32;
            const pos = buildTurningDrill(counts, STEP_6_TO_5, 0, CRAB_ANGLES);
            const feet = Array.from({ length: counts }, () => ({
                pace: "single" as const,
                moving: "straightLeg" as const,
                onHolds: "stand" as const,
                stepOffFoot: "right" as const,
            }));

            const tPlan0 = performance.now();
            const plan = planMarcher({
                manifest,
                heightClass: 1,
                heading: 0,
                positions: pos,
                bpm: new Float64Array(counts).fill(120),
                feet,
                crab: true,
                liveChange: live.request,
            });
            const planMs = performance.now() - tPlan0;

            // Now mirror what Performers.tsx + useMarcherBodies.ts do at bake time
            const rowNames = plannedClips([plan]);
            const toLoad = clipsToLoad([...rowNames], "left");

            const tResolve0 = performance.now();
            const clipMap: Record<string, THREE.AnimationClip> = {};
            let syncLiveBuilds = 0;
            const origResolve = clipSet.resolve;
            clipSet.resolve = (name: string) => {
                syncLiveBuilds++;
                return origResolve?.(name);
            };
            for (const n of toLoad) {
                const c = clipSet.get(prepBase(plainRow(n).row));
                if (!c) throw new Error(`missing clip ${n}`);
                clipMap[n] = c;
            }
            const resolveMs = performance.now() - tResolve0;

            const tBake0 = performance.now();
            const bodies = new Map<BodyType, LoadedBody>([
                ["neutral-average", { scene: body.scene, mesh: mesh! }],
            ]);
            const baked = bakeForBodies(bodies, clipMap, "left", [], rowNames);
            baked.texture.dispose();
            const bakeMs = performance.now() - tBake0;

            // each change as the scheduler builds it near the playhead
            const tBuild0 = performance.now();
            for (const site of plan.sites ?? [])
                live.build(plainRow(site.row).row);
            const buildMs = performance.now() - tBuild0;

            // eslint-disable-next-line no-console
            console.log(
                `[BENCH] right-foot-bake: plan=${planMs.toFixed(1)} ms, clipResolve=${resolveMs.toFixed(1)} ms (syncLiveBuilds=${syncLiveBuilds}), bake=${bakeMs.toFixed(1)} ms, rows=${rowNames.size}, ` +
                    `changes=${plan.sites?.length ?? 0} built in ${buildMs.toFixed(1)} ms (${live.builds} builds)`,
            );
            expect(rowNames.size).toBeGreaterThan(0);
            // planning and the bake build no change
            expect(syncLiveBuilds).toBe(0);
        }, 30_000);
    },
);
