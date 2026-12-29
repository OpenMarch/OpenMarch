// cspell:ignore hfov
/**
 * Draws the picture part of a transition between two cuts (fork #1524) over the scene: a
 * crossfade's incoming camera, blended in, or a dip's black. Mounted while one runs
 * (`pictureTransition.ts`), or the lane has one to come.
 *
 * A crossfade draws the show a second time, from the incoming camera, so it is the one costly
 * transition. To keep it smooth live:
 * - the second picture is drawn at reduced resolution (`INCOMING_SCALE`): half see-through while
 *   it fades in, it doesn't look soft, and it is drawn sharp by the cut's count;
 * - it reuses this frame's shadow map instead of drawing the shadows again, and the performers'
 *   animation, which every frame does once;
 * - it goes straight to the screen, without bloom or focus. A Human eye camera fades in through
 *   its own lens (a second post pass, `drawThroughEye`), so nothing changes when the fade ends.
 *
 * Nothing may change when the fade ends for a plain camera either. three hazes and tone maps in
 * another order into a picture than onto the screen (there, haze goes over the finished colors;
 * in a picture, into the light before tone mapping), which made far, dark things such as trees
 * lighter until the fade ended. So a camera the screen will show straight is drawn into a picture
 * three treats as the screen (`screenTarget`), and one the post pass will show, as that pass does.
 * Video export draws offline and can draw both pictures in full.
 *
 * Its frame runs after the post pass's (`PostFx.tsx`, priority 1); while none is mounted it draws
 * the scene itself first, as a frame with a priority takes drawing over from the canvas.
 *
 * Drawing into a picture rather than the screen needs other shader versions, and the GPU's own
 * setup for that kind of picture; done at the first crossfade, that froze the view for a second
 * or more. So while the lane has a crossfade this stays mounted and prepares each one ahead:
 * shaders compiled off the main thread (`compileAsync`), then one small draw per camera.
 */
import { fullDetail } from "@/view3d/core/exportDetail";
import { useEffect, useMemo } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
    SRGBColorSpace,
    type Material,
    type Object3D,
    type Texture,
    type WebGLRenderer,
    HalfFloatType,
    Mesh,
    MeshBasicMaterial,
    OrthographicCamera,
    PerspectiveCamera,
    PlaneGeometry,
    Scene,
    ShaderMaterial,
    WebGLRenderTarget,
} from "three";
import { activePostPipeline, NO_BLOOM, postBlooms } from "./PostFx";
import { createPostPipeline, type PostPipeline } from "@/view3d/core/post";
import {
    createSeatViewSource,
    SEAT_VIEW_DEFAULTS,
    seatViewLook,
    type SeatViewLook,
    type SeatViewSource,
} from "@/view3d/core/post/seatViewSource";
import { seatViewSharpness } from "./SeatView";
import { useDirectorStore } from "./cinema/directorStore";
import { useCameraStore } from "./camera/cameraStore";
import { cameraLens, clampEyeWidth } from "@/view3d/core/cameraList";
import { transitionPose } from "./cinema/transitionPose";
import { useView3dSceneStore } from "./sceneStore";
import { requestDraw } from "./drawWake";
import {
    pictureTransition,
    usePictureTransitionStore,
} from "./cinema/pictureTransition";

/**
 * Sets what the overlay draws: a picture (white, so it shows as is) or, with none, black. It asks
 * three to rebuild the material only when that changes, not every frame.
 */
function setOverlay(
    material: MeshBasicMaterial,
    map: Texture | null,
    toneMapped: boolean,
) {
    material.color.set(map ? 0xffffff : 0x000000);
    if (material.map === map && material.toneMapped === toneMapped) return;
    // A picture added or removed, or tone mapping changed, needs another shader version
    const rebuild =
        (material.map === null) !== (map === null) ||
        material.toneMapped !== toneMapped;
    material.map = map;
    material.toneMapped = toneMapped;
    if (rebuild) material.needsUpdate = true;
}

/** The incoming camera's picture size, as a share of the canvas: high, then low quality. */
const INCOMING_SCALE = { high: 0.75, low: 0.5 } as const;

declare global {
    interface Window {
        /**
         * Set by a test to arrays: each crossfade frame's draw times are pushed, in ms, the
         * incoming camera's and the scene's own (with no post pass mounted)
         */
        __view3dCrossfadeMs?: number[];
        __view3dSceneMs?: number[];
    }
}

export default function TransitionDraw({
    always = false,
}: {
    /** Kept mounted throughout: a video export, whose fades come from its own cuts (#1522) */
    always?: boolean;
}) {
    const running = usePictureTransitionStore((s) => s.running);
    // Mounted while the lane could play a fade (one is set, or a cut's menu may preview one),
    // to prepare it before the first
    const fades = useDirectorStore((s) => s.mode && s.cuts.length > 1);
    return running || fades || always ? <Draw /> : null;
}

/** How long after the lane's crossfades or the scene change the warm-up waits (ms). */
const WARM_DELAY_MS = 1500;

/**
 * What draws a crossfade's incoming Human eye camera through its lens: a post pass of its own
 * (`core/post/pipeline.ts`), its lens source, and the picture it finishes into, display colors.
 */
interface EyeDraw {
    readonly pipeline: PostPipeline;
    readonly source: SeatViewSource;
    readonly picture: WebGLRenderTarget;
    readonly look: SeatViewLook;
    dispose(): void;
}

function createEyeDraw(gl: WebGLRenderer): EyeDraw {
    const pipeline = createPostPipeline(gl, { ...NO_BLOOM });
    const source = createSeatViewSource(gl, { ...SEAT_VIEW_DEFAULTS });
    const picture = new WebGLRenderTarget(1, 1);
    picture.texture.colorSpace = SRGBColorSpace;
    return {
        pipeline,
        source,
        picture,
        look: seatViewLook(),
        dispose() {
            pipeline.dispose();
            source.dispose();
            picture.dispose();
        },
    };
}

/**
 * Draws `camera` through the Human eye lens at `widthDeg` into `eye.picture`, `width` by `height`,
 * as the 3D View draws a Human eye camera all the way in (`SeatView.tsx`).
 */
function drawThroughEye(
    gl: WebGLRenderer,
    eye: EyeDraw,
    scene: Object3D,
    camera: PerspectiveCamera,
    widthDeg: number,
    width: number,
    height: number,
): Texture {
    if (eye.picture.width !== width || eye.picture.height !== height)
        eye.picture.setSize(width, height);
    const kit = useView3dSceneStore.getState().kit;
    const quality = useView3dSceneStore.getState().quality;
    const look = seatViewLook(kit?.seatView, eye.look);
    const settings = eye.source.settings;
    settings.hfovDeg = widthDeg;
    settings.d = look.d;
    settings.s = look.s;
    settings.lift = SEAT_VIEW_DEFAULTS.lift;
    settings.sharpness = seatViewSharpness(quality, 1);
    const lens = eye.source.update(camera, width, height);
    eye.pipeline.render(scene as Scene, camera, {
        lens,
        samples: quality === "low" ? 0 : 4,
        output: eye.picture,
    });
    return eye.picture.texture;
}

/** A crossfade's incoming picture size, in pixels: the canvas's, scaled by quality. */
function incomingSize(gl: WebGLRenderer): [width: number, height: number] {
    const quality = useView3dSceneStore.getState().quality;
    // A Full-quality video export draws both pictures in full
    const scale = fullDetail()
        ? 1
        : INCOMING_SCALE[quality === "low" ? "low" : "high"];
    return [
        Math.max(1, Math.round(gl.domElement.width * scale)),
        Math.max(1, Math.round(gl.domElement.height * scale)),
    ];
}

/** The picture a crossfade's incoming camera is drawn into. */
function incomingTarget(width: number, height: number): WebGLRenderTarget {
    return new WebGLRenderTarget(width, height, {
        type: HalfFloatType,
        samples: 4,
    });
}

/**
 * The same for a camera the screen shows straight: finished colors, as three draws them onto the
 * screen. `isXRRenderTarget` is how three knows a picture that stands in for the screen (a
 * headset's); with the format spelled out, its colors are stored and read as they are.
 */
function screenTarget(width: number, height: number): WebGLRenderTarget {
    const target = new WebGLRenderTarget(width, height, {
        samples: 4,
        colorSpace: SRGBColorSpace,
        internalFormat: "RGBA8",
    });
    return Object.assign(target, { isXRRenderTarget: true });
}

/** Whether a camera, once on, is shown straight rather than through the post pass. */
const shownStraight = (focuses: boolean) => !focuses && !postBlooms();

/** Draws a `screenTarget` picture over the screen, its finished colors untouched. */
function screenOverlay(): ShaderMaterial {
    return new ShaderMaterial({
        uniforms: { map: { value: null }, opacity: { value: 0 } },
        vertexShader: /* glsl */ `
varying vec2 vUv;
void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`,
        fragmentShader: /* glsl */ `
uniform sampler2D map;
uniform float opacity;
varying vec2 vUv;
void main() {
    gl_FragColor = vec4(texture2D(map, vUv).rgb, opacity);
}`,
        transparent: true,
        depthTest: false,
        depthWrite: false,
        toneMapped: false,
    });
}

function Draw() {
    const gl = useThree((s) => s.gl);
    const parts = useMemo(() => {
        const target = incomingTarget(1, 1);
        const screen = screenTarget(1, 1);
        const straight = screenOverlay();
        straight.uniforms.map.value = screen.texture;
        const material = new MeshBasicMaterial({
            transparent: true,
            depthTest: false,
            depthWrite: false,
        });
        const quad = new Mesh<PlaneGeometry, Material>(
            new PlaneGeometry(2, 2),
            material,
        );
        quad.frustumCulled = false;
        const overlay = new Scene();
        overlay.add(quad);
        return {
            target,
            material,
            screen,
            straight,
            quad,
            overlay,
            flat: new OrthographicCamera(-1, 1, 1, -1, 0, 1),
            incoming: new PerspectiveCamera(),
            // Made at the first Human eye camera a crossfade brings in
            eye: null as EyeDraw | null,
            /** Overlay kinds to draw once, see-through, in the next frame (the warm-up's) */
            overlayWarm: [] as (readonly [Texture | null, boolean, boolean])[],
            straightWarm: false,
        };
    }, []);
    // Draws each crossfade's incoming camera once, small, ahead of the first crossfade: the GPU
    // builds what it draws with into that kind of picture then, not mid-show
    const scene = useThree((s) => s.scene);
    const sceneCamera = useThree((s) => s.camera);
    const kit = useView3dSceneStore((s) => s.kit);
    const cameras = useView3dSceneStore((s) => s.cameras);
    // Every camera a cut after the first brings in: a crossfade, or a crossfade previewed
    const incomingIds = useDirectorStore((s) =>
        s.cuts
            .slice(1)
            .map((cut) => cut.cameraId ?? "")
            .join("|"),
    );
    const dips = useDirectorStore((s) => s.cuts.length > 1);
    const eyeDrawable = useCameraStore((s) => s.eyeLensDrawable);
    useEffect(() => {
        if (!incomingIds && !dips) return;
        let stopped = false;
        const timer = window.setTimeout(() => {
            void warmCrossfades().catch((error: unknown) =>
                console.warn("3D View: couldn't prepare a crossfade", error),
            );
        }, WARM_DELAY_MS);
        return () => {
            stopped = true;
            window.clearTimeout(timer);
        };

        /**
         * First the shaders, compiled off the main thread (`compileAsync`, with the picture each
         * draws into bound), then one small draw per camera: the GPU's own setup for that kind
         * of picture, which compiling doesn't cover, is then quick and happens now, not mid-show.
         */
        async function warmCrossfades() {
            const ids = incomingIds ? [...new Set(incomingIds.split("|"))] : [];
            const [width, height] = incomingSize(gl);
            const shots = ids.flatMap((id) => {
                const pose = transitionPose(id || null, cameras, 0, null);
                if (!pose) return [];
                const camera = new PerspectiveCamera(
                    pose.fovDeg,
                    // Shaped as the real one: the lens sizes its source by it
                    width / height,
                    (sceneCamera as PerspectiveCamera).near,
                    (sceneCamera as PerspectiveCamera).far,
                );
                camera.position.set(...pose.position);
                camera.lookAt(...pose.target);
                if (pose.rollDeg !== 0)
                    camera.rotateZ((-pose.rollDeg * Math.PI) / 180);
                camera.updateMatrixWorld();
                const seat = cameras.find((c) => c.id === id);
                const eyeWidthDeg =
                    seat && eyeDrawable && cameraLens(seat) === "eye"
                        ? clampEyeWidth(
                              seat.eyeWidthDeg ??
                                  seatViewLook(kit?.seatView).hfovDeg,
                          )
                        : null;
                return [
                    {
                        camera,
                        eyeWidthDeg,
                        straight: shownStraight(!!seat?.focus),
                    },
                ];
            });
            const compileInto = async (
                target: WebGLRenderTarget | null,
                what: Object3D,
                camera: PerspectiveCamera | OrthographicCamera,
            ) => {
                const drawingTo = gl.getRenderTarget();
                gl.setRenderTarget(target);
                const done = gl.compileAsync(what, camera);
                gl.setRenderTarget(drawingTo);
                await done;
            };
            for (const shot of shots) {
                if (stopped) return;
                if (shot.eyeWidthDeg !== null) parts.eye ??= createEyeDraw(gl);
                await compileInto(
                    shot.eyeWidthDeg !== null
                        ? parts.eye!.pipeline.sceneTarget
                        : shot.straight
                          ? parts.screen
                          : parts.target,
                    scene,
                    shot.camera,
                );
            }
            // The overlay, as a fade draws it: a crossfade plain and through the lens, a dip's black
            const { material, quad } = parts;
            const plain = shots.filter((shot) => shot.eyeWidthDeg === null);
            const straight = plain.some((shot) => shot.straight);
            const overlays = () =>
                [
                    [
                        parts.target.texture,
                        true,
                        plain.some((shot) => !shot.straight),
                    ],
                    [parts.eye?.picture.texture ?? null, false, !!parts.eye],
                    [null, false, dips],
                ] as const;
            for (const [map, toneMapped, wanted] of overlays()) {
                if (stopped || !wanted) continue;
                setOverlay(material, map, toneMapped);
                quad.material = material;
                await compileInto(null, parts.overlay, parts.flat);
            }
            if (straight && !stopped) {
                quad.material = parts.straight;
                await compileInto(null, parts.overlay, parts.flat);
            }
            if (stopped) return;
            // Into pictures only: the screen is drawn in a frame (`overlayWarm` below)
            const small = incomingTarget(8, 8);
            const smallScreen = screenTarget(8, 8);
            const drawingTo = gl.getRenderTarget();
            try {
                for (const shot of shots) {
                    if (shot.eyeWidthDeg !== null)
                        drawThroughEye(
                            gl,
                            parts.eye!,
                            scene,
                            shot.camera,
                            shot.eyeWidthDeg,
                            width,
                            height,
                        );
                    else {
                        gl.setRenderTarget(shot.straight ? smallScreen : small);
                        gl.clear();
                        gl.render(scene, shot.camera);
                    }
                }
            } finally {
                gl.setRenderTarget(drawingTo);
                small.dispose();
                smallScreen.dispose();
            }
            // The overlay once per kind, see-through, in the next frame drawn
            parts.overlayWarm = overlays().filter(([, , wanted]) => wanted);
            parts.straightWarm = straight;
            requestDraw(100);
        }
    }, [
        gl,
        scene,
        sceneCamera,
        kit,
        cameras,
        incomingIds,
        dips,
        eyeDrawable,
        parts,
    ]);

    useEffect(
        () => () => {
            parts.target.dispose();
            parts.screen.dispose();
            parts.straight.dispose();
            parts.eye?.dispose();
            parts.material.dispose();
            parts.quad.geometry.dispose();
            gl.setRenderTarget(null);
        },
        [gl, parts],
    );

    useFrame(({ scene, camera }) => {
        // With no post pass mounted, nothing else draws the scene this frame
        if (!activePostPipeline()) {
            const probe = window.__view3dSceneMs;
            probe && gl.getContext().finish();
            const began = probe ? performance.now() : 0;
            gl.setRenderTarget(null);
            gl.render(scene, camera);
            if (probe) {
                gl.getContext().finish();
                probe.push(performance.now() - began);
            }
        }
        const { material, straight, quad, incoming } = parts;
        if (parts.overlayWarm.length > 0 || parts.straightWarm) {
            const clears = gl.autoClear;
            gl.autoClear = false;
            gl.setRenderTarget(null);
            for (const [map, toneMapped] of parts.overlayWarm) {
                setOverlay(material, map, toneMapped);
                material.opacity = 0;
                quad.material = material;
                gl.render(parts.overlay, parts.flat);
            }
            if (parts.straightWarm) {
                straight.uniforms.opacity.value = 0;
                quad.material = straight;
                gl.render(parts.overlay, parts.flat);
            }
            gl.autoClear = clears;
            parts.overlayWarm = [];
            parts.straightWarm = false;
        }
        const now = pictureTransition();
        if (!now || now.amount <= 0) return;
        quad.material = material;
        if (now.kind === "crossfade") {
            const [width, height] = incomingSize(gl);
            const onScreen = shownStraight(now.focuses);
            const target = onScreen ? parts.screen : parts.target;
            if (target.width !== width || target.height !== height)
                target.setSize(width, height);
            const main = camera as PerspectiveCamera;
            incoming.near = main.near;
            incoming.far = main.far;
            incoming.aspect = width / height;
            incoming.fov = now.pose.fovDeg;
            incoming.position.set(...now.pose.position);
            incoming.lookAt(...now.pose.target);
            if (now.pose.rollDeg !== 0)
                incoming.rotateZ((-now.pose.rollDeg * Math.PI) / 180);
            incoming.updateProjectionMatrix();
            incoming.updateMatrixWorld();
            const probe = window.__view3dCrossfadeMs;
            const context = probe ? gl.getContext() : null;
            context?.finish();
            const began = probe ? performance.now() : 0;
            // The incoming camera sees the crowd its own way, clear around its own seat
            const crowd = useView3dSceneStore.getState().crowd;
            crowd?.drawFor("incoming");
            try {
                // The shadow map is this frame's: the scene's own draw used up its update
                // (`DrawWhenNeeded` keeps `autoUpdate` off and asks for one when things move)
                if (now.eyeWidthDeg !== null) {
                    // A Human eye camera fades in through its own lens, as it shows once in
                    parts.eye ??= createEyeDraw(gl);
                    setOverlay(
                        material,
                        drawThroughEye(
                            gl,
                            parts.eye,
                            scene,
                            incoming,
                            now.eyeWidthDeg,
                            width,
                            height,
                        ),
                        false,
                    );
                } else {
                    gl.setRenderTarget(target);
                    gl.clear();
                    gl.render(scene, incoming);
                    if (onScreen) quad.material = straight;
                    else setOverlay(material, target.texture, true);
                }
            } finally {
                crowd?.drawFor("main");
            }
            if (probe && context) {
                context.finish();
                probe.push(performance.now() - began);
            }
            gl.setRenderTarget(null);
        } else setOverlay(material, null, false);
        material.opacity = now.amount;
        straight.uniforms.opacity.value = now.amount;
        const clears = gl.autoClear;
        gl.autoClear = false;
        gl.render(parts.overlay, parts.flat);
        gl.autoClear = clears;
    }, 2);
    return null;
}
