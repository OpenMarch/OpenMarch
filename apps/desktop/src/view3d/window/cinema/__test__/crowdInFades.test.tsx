// cspell:words hfov
/**
 * Who each picture of a transition shows in the stands (#1321), in the 3D View and in a video
 * export: the real rig, export camera and draw, with a stand-in renderer that notes who is drawn.
 */
import { cleanup, render } from "@testing-library/react";
import {
    Group,
    PerspectiveCamera,
    Scene,
    type Camera,
    Vector3,
    type InstancedMesh,
    type Object3D,
    type Vector3Tuple,
} from "three";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { buildCrowd, type Crowd } from "@/view3d/core/environment/crowd";
import type { KitResult } from "@/view3d/core/types";
import type { TimedCut } from "@/cameraLane/cameraLaneModel";
import type { CutTransition } from "@/db-functions/cameraCuts";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import ExportCamera from "@/view3d/export/ExportCamera";
import {
    CROWD_CLEAR_RADIUS,
    useView3dSceneStore,
    type ViewCamera,
} from "../../sceneStore";
import CameraRig from "../../camera/CameraRig";
import TransitionDraw from "../../TransitionDraw";
import { useDirectorStore } from "../directorStore";
import { setPictureTransition } from "../pictureTransition";
import { drawnNow, stand } from "@/view3d/core/environment/__test__/crowdDrawn";

type Frame = { run: (state: unknown, dt: number) => void; priority: number };
const three = vi.hoisted(() => ({
    state: {} as Record<string, unknown>,
    frames: new Map<unknown, unknown>(),
}));
vi.mock("@react-three/fiber", async (original) => {
    const { useRef } = await import("react");
    return {
        ...(await original<object>()),
        useThree: (pick: (state: unknown) => unknown) => pick(three.state),
        useFrame: (run: unknown, priority = 0) => {
            const key = useRef({});
            three.frames.set(key, { run, priority });
        },
    };
});
vi.mock("@tanstack/react-query", async (original) => ({
    ...(await original<object>()),
    useQuery: () => ({ data: undefined }),
}));
vi.mock("@/hooks/useTimingObjects", () => ({
    useTimingObjects: () => ({ beats: [] }),
}));
/** Where performer 7 is drawn. */
const performerAt = vi.hoisted(() => ({
    current: null as readonly number[] | null,
}));
vi.mock("../../camera/performerTrack", async (original) => ({
    ...(await original<object>()),
    performerPoseInto: (_: number, pose: Record<string, unknown>) => {
        if (!performerAt.current) return false;
        const [x, y, z] = performerAt.current;
        Object.assign(pose, { x, y, z, heading: 0, height: 1.75 });
        return true;
    },
}));
vi.mock("../subjectPoints", () => ({ useCinemaContext: () => ({}) }));
// A missing camera's wide shot, here from the home stand
vi.mock("../directorStore", async (original) => ({
    ...(await original<object>()),
    wideShotPose: () => ({
        position: [0, 3.8, 34],
        target: [0, 0, 0],
        fovDeg: 45,
    }),
}));

const camera = (id: string, position: Vector3Tuple): ViewCamera => ({
    id,
    kind: "view",
    label: id,
    position,
    target: [0, 0, 0],
    fovDeg: 45,
});
/** In the sixth row of the stand at +Z, in the seventh of the other, a few seats from the first, and on the field. */
const HOME = camera("home", [0, 3.8, 34]);
const AWAY = camera("away", [5, 4.2, -34.8]);
const NEXT_TO_HOME = camera("nextToHome", [3, 3.8, 34]);
const SIDELINE = camera("sideline", [0, 1.7, 14]);

/** Not in the venue's list: the wide shot plays. */
const MISSING = camera("missing", [0, 3.8, 34]);
const FOLLOWING = {
    ...camera("following", [0, 3, 12]),
    follow: { marcherId: 7, mode: "third" },
} as unknown as ViewCamera;

const FADE = { fromMs: 1000, startMs: 2000, toMs: 2000 };
const MOVE = { fromMs: 1000, startMs: 1000, toMs: 2000 };

/** Two cuts: `from`, then `to` by `transition`. */
const cutsOf = (
    from: ViewCamera,
    to: ViewCamera,
    transition: CutTransition,
): TimedCut[] => [
    { cutId: 1, startMs: 0, cameraId: from.id },
    {
        cutId: 2,
        cameraId: to.id,
        transition,
        ...(transition === "smooth" ? MOVE : FADE),
    },
];

/** One frame: who each picture drawn showed, and from where. */
interface Picture {
    from: Vector3Tuple;
    all: Set<string>;
    figures: Set<string>;
}

let crowd: Crowd;
let kitRoot: Group;
let pictures: Picture[];
let main: PerspectiveCamera;

function newCrowd(style: "blocks" | "people") {
    crowd = buildCrowd([...stand(1), ...stand(-1)], {
        density: 1,
        style,
        keepInView: { minX: -20, maxX: 20, minZ: -29, maxZ: 29 },
    });
    kitRoot.add(crowd.object);
    useView3dSceneStore.setState({ crowd });
}

/** Draws the frame at `ms` as the scene does: camera, the crowd's own work, then the pictures. */
function frameAt(ms: number): Picture[] {
    useView3dSyncStore.setState({ showMs: () => ms });
    pictures = [];
    const frames = [...three.frames.values()] as Frame[];
    const run = (priority: number) =>
        frames
            .filter((frame) => frame.priority === priority)
            .forEach((frame) => frame.run(three.state, 1 / 60));
    run(-1);
    // What `Scene.tsx` does each frame
    crowd.follow(main.position.toArray());
    run(2);
    return pictures;
}

/** Who a camera alone, chosen and still, shows: what its picture must show throughout a fade. */
function alone(seat: ViewCamera, style: "blocks" | "people"): Picture {
    const one = buildCrowd([...stand(1), ...stand(-1)], {
        density: 1,
        style,
        keepInView: { minX: -20, maxX: 20, minZ: -29, maxZ: 29 },
    });
    one.clearAround(seat.position as Vector3Tuple, CROWD_CLEAR_RADIUS);
    const drawn = drawnNow(one);
    one.dispose();
    return { from: seat.position as Vector3Tuple, ...drawn };
}

/** People in one picture and not the other. */
function changes(a: Picture, b: Picture): string[] {
    const out = [...a.all].filter((who) => !b.all.has(who));
    for (const who of b.all) if (!a.all.has(who)) out.push(who);
    return out;
}

/** Whether two pictures are from the same place, but for rounding. */
const standsAt = (a: Picture, b: Picture) =>
    new Vector3(...a.from).distanceTo(new Vector3(...b.from)) < 1e-6;

/** How many people `picture` shows in the seats cleared for `seat`. */
function inTheWay(picture: Picture, seat: ViewCamera): number {
    const [x, , z] = seat.position;
    // A little inside the cleared radius, as seats are up and down from the eye too
    return [...picture.all].filter((who) => {
        const [px, pz] = who.split(",").map(Number);
        return Math.hypot(px - x, pz - z) < CROWD_CLEAR_RADIUS - 1;
    }).length;
}

describe.each(["3D View", "video export"] as const)(
    "the crowd in a transition, %s",
    (where) => {
        const show = (cuts: TimedCut[]) => {
            render(
                <>
                    {where === "3D View" ? (
                        <CameraRig />
                    ) : (
                        <ExportCamera shot={{ kind: "cuts", cuts }} />
                    )}
                    <TransitionDraw always />
                </>,
            );
            useDirectorStore.setState({ mode: true, directing: true, cuts });
        };

        beforeEach(() => {
            const scene = new Scene();
            main = new PerspectiveCamera(45, 16 / 9, 0.1, 1000);
            kitRoot = new Group();
            scene.add(kitRoot);
            three.frames.clear();
            three.state = {
                scene,
                camera: main,
                size: { width: 1600, height: 900 },
                gl: {
                    domElement: document.createElement("canvas"),
                    setRenderTarget() {},
                    getRenderTarget: () => null,
                    clear() {},
                    autoClear: true,
                    render(what: Object3D, camera: Camera) {
                        if (what !== scene) return;
                        pictures.push({
                            from: camera.position.toArray(),
                            ...drawnNow(crowd),
                        });
                    },
                },
            };
            useView3dSceneStore.setState({
                kitId: null,
                kit: {
                    root: kitRoot,
                    cameras: [],
                    seatRows: [],
                    pickTargets: [],
                    focus: [0, 0, 0],
                } as unknown as KitResult,
                cameras: [HOME, AWAY, NEXT_TO_HOME, SIDELINE, FOLLOWING],
            });
        });
        afterEach(() => {
            cleanup();
            setPictureTransition(null);
            useDirectorStore.setState({
                mode: false,
                directing: false,
                free: false,
                cuts: [],
                preview: null,
            });
            crowd.dispose();
            useView3dSceneStore.setState({ kit: null, crowd: null });
        });

        describe.each(["blocks", "people"] as const)("%s", (style) => {
            it.each([
                ["between two stands", HOME, AWAY],
                ["between seats close together", HOME, NEXT_TO_HOME],
                ["to a camera on the field", HOME, SIDELINE],
                ["from a camera on the field", SIDELINE, AWAY],
                ["from a camera the venue no longer has", MISSING, AWAY],
                ["to a camera the venue no longer has", AWAY, MISSING],
            ])("nobody comes or goes in a crossfade %s", (_, from, to) => {
                newCrowd(style);
                show(cutsOf(from, to, "crossfade"));
                const outgoing = alone(from, style);
                const incoming = alone(to, style);
                // Played, then scrubbed back over it, and through it again
                for (const ms of [
                    900, 1000, 1010, 1500, 900, 1300, 1990, 2000, 2100, 1900,
                    1200, 900, 1100, 1950, 2000,
                ]) {
                    const drawn = frameAt(ms);
                    const fading = ms > 1000 && ms < 2000;
                    expect(drawn).toHaveLength(fading ? 2 : 1);
                    const on = ms >= 2000 ? incoming : outgoing;
                    expect(standsAt(drawn[0], on)).toBe(true);
                    expect(changes(drawn[0], on)).toEqual([]);
                    expect(drawn[0].figures).toEqual(on.figures);
                    if (!fading) continue;
                    expect(standsAt(drawn[1], incoming)).toBe(true);
                    expect(changes(drawn[1], incoming)).toEqual([]);
                    // The same people near it, too: nobody turns from a card into a figure
                    expect(drawn[1].figures).toEqual(incoming.figures);
                }
            });

            it("nobody comes or goes in a fade that starts as the last one ends", () => {
                newCrowd(style);
                const cuts = cutsOf(HOME, AWAY, "crossfade");
                show([
                    ...cuts,
                    {
                        cutId: 3,
                        cameraId: NEXT_TO_HOME.id,
                        transition: "crossfade",
                        fromMs: 2000,
                        startMs: 3000,
                        toMs: 3000,
                    },
                ]);
                const [a, b, c] = [HOME, AWAY, NEXT_TO_HOME].map((seat) =>
                    alone(seat, style),
                );
                for (const [ms, on, incoming] of [
                    [1500, a, b],
                    [2500, b, c],
                    [1500, a, b],
                    [2999, b, c],
                ] as const) {
                    const drawn = frameAt(ms);
                    expect(changes(drawn[0], on)).toEqual([]);
                    expect(changes(drawn[1], incoming)).toEqual([]);
                }
                expect(changes(frameAt(3000)[0], c)).toEqual([]);
            });

            it("a dip to black changes the crowd with the camera, in the black", () => {
                newCrowd(style);
                show(cutsOf(HOME, AWAY, "dip"));
                const outgoing = alone(HOME, style);
                const incoming = alone(AWAY, style);
                for (const ms of [900, 1100, 1490, 1500, 1900, 2000, 1400]) {
                    const drawn = frameAt(ms);
                    expect(drawn).toHaveLength(1);
                    const on = ms >= 1500 ? incoming : outgoing;
                    expect(standsAt(drawn[0], on)).toBe(true);
                    expect(changes(drawn[0], on)).toEqual([]);
                }
            });

            it("a smooth move keeps the seats clear at the end it is nearest", () => {
                newCrowd(style);
                show(cutsOf(HOME, AWAY, "smooth"));
                frameAt(900);
                for (const ms of [
                    1000, 1100, 1490, 1500, 1900, 1999, 1600, 1400, 1010,
                ])
                    expect(
                        inTheWay(frameAt(ms)[0], ms < 1500 ? HOME : AWAY),
                    ).toBe(0);
                expect(changes(frameAt(2000)[0], alone(AWAY, style))).toEqual(
                    [],
                );
                expect(changes(frameAt(900)[0], alone(HOME, style))).toEqual(
                    [],
                );
            });

            it("does the crowd's work once a fade, not each frame", () => {
                newCrowd(style);
                show(cutsOf(HOME, AWAY, "crossfade"));
                const written = () => {
                    let versions = 0;
                    crowd.object.traverse((object) => {
                        const mesh = object as InstancedMesh;
                        if (mesh.isInstancedMesh)
                            versions += mesh.instanceMatrix.version;
                    });
                    return versions;
                };
                frameAt(900);
                frameAt(1001);
                const atStart = written();
                for (let ms = 1010; ms < 2000; ms += 10) frameAt(ms);
                for (let ms = 1990; ms > 900; ms -= 10) frameAt(ms);
                expect(written()).toBe(atStart);
            });

            it("a crowd rebuilt during a fade is clear for both cameras", () => {
                newCrowd(style);
                show(cutsOf(HOME, AWAY, "crossfade"));
                frameAt(1400);
                crowd.object.removeFromParent();
                crowd.dispose();
                newCrowd(style);
                // As `Scene.tsx` does when it adds a crowd
                crowd.clearAround(HOME.position as Vector3Tuple, 4.9);
                const drawn = frameAt(1500);
                expect(changes(drawn[0], alone(HOME, style))).toEqual([]);
                expect(changes(drawn[1], alone(AWAY, style))).toEqual([]);
            });

            it("fades to a performer's camera over a full stand", () => {
                newCrowd(style);
                performerAt.current = [0, 0, 20];
                show(cutsOf(HOME, FOLLOWING, "crossfade"));
                for (const ms of [900, 1500, 1900]) {
                    const drawn = frameAt(ms);
                    expect(changes(drawn[0], alone(HOME, style))).toEqual([]);
                    if (ms > 1000) expect(drawn[1].all.size).toBe(crowd.count);
                }
                // Nobody is left hidden around the seat it came from
                expect(frameAt(2000)[0].all.size).toBe(crowd.count);
                expect(changes(frameAt(1500)[0], alone(HOME, style))).toEqual(
                    [],
                );
            });

            if (where === "3D View") {
                it("holds in the preview from the cut's menu", () => {
                    newCrowd(style);
                    show(cutsOf(HOME, AWAY, "cut"));
                    const now = vi.spyOn(performance, "now");
                    useDirectorStore.setState({
                        preview: {
                            cutId: 2,
                            transition: "crossfade",
                            durationMs: 1000,
                            startedAt: 0,
                        },
                    });
                    // The playhead sits on the cut; twice around the loop
                    for (const at of [100, 1200, 1690, 2300, 2500, 3600]) {
                        now.mockReturnValue(at);
                        const drawn = frameAt(2000);
                        expect(changes(drawn[0], alone(HOME, style))).toEqual(
                            [],
                        );
                        if (drawn.length > 1)
                            expect(
                                changes(drawn[1], alone(AWAY, style)),
                            ).toEqual([]);
                    }
                    useDirectorStore.setState({ preview: null });
                    expect(
                        changes(frameAt(2000)[0], alone(AWAY, style)),
                    ).toEqual([]);
                    now.mockRestore();
                });

                it("puts the crowd back when the incoming draw throws", () => {
                    newCrowd(style);
                    show(cutsOf(HOME, AWAY, "crossfade"));
                    frameAt(900);
                    const gl = three.state.gl as {
                        render: (scene: unknown, camera: unknown) => void;
                    };
                    const render = gl.render;
                    let draws = 0;
                    gl.render = (scene, camera) => {
                        if (scene === three.state.scene && ++draws === 2)
                            throw new Error("boom");
                        render(scene, camera);
                    };
                    expect(() => frameAt(1500)).toThrow("boom");
                    gl.render = render;
                    expect(
                        changes(frameAt(900)[0], alone(HOME, style)),
                    ).toEqual([]);
                });

                it("keeps the outgoing camera's crowd when Director Mode ends mid-fade", () => {
                    newCrowd(style);
                    show(cutsOf(HOME, AWAY, "crossfade"));
                    frameAt(900);
                    frameAt(1500);
                    useDirectorStore.getState().setMode(false);
                    const drawn = frameAt(1510);
                    expect(drawn).toHaveLength(1);
                    expect(changes(drawn[0], alone(HOME, style))).toEqual([]);
                });
            }
        });
    },
);
