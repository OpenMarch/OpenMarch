// cspell:ignore Panini hfov multisampling
/**
 * The Human eye lens (docs/3d/ui.md UI-3; called Seat view in code): the
 * canvas shows what a person's eyes would see from the camera rather than
 * what a phone photo from there shows. A wide field of view through a
 * Panini lens and the shadows lifted a little as an adapted eye sees them.
 * At a seat or floor camera the head also turns with a drag
 * (`camera/CameraRig.tsx`); that is the rig's, not the lens's.
 *
 * The drawing is the post pipeline's (`core/post/pipeline.ts`, mounted by
 * `PostFx.tsx`), the same one that blooms a venue's lamps, so Seat view and
 * bloom draw together. This is the blend controller that feeds it: the lens's
 * source camera and column table (`core/post/seatViewSource.ts`) and how far
 * in the blend is.
 *
 * It is on while the camera chosen last has the Human eye lens type, or the
 * view is at a picked seat (`useCameraStore().eyeLens`; Human eye is the
 * automatic type at seat and floor cameras, `cameraLens` in
 * `core/cameraList.ts`), the Director is off and the renderer can draw it
 * (`eyeLensDrawable`: not on WebGL drawn in software). At low quality the
 * source is drawn without multisampling (`PostFx.tsx`). Its width is the camera's
 * eye width (`seatLens.hfovDeg`). With the Camera type, the canvas shows the
 * photo-matched camera as before, which is how venues are checked against
 * reference photos.
 *
 * Going in or out blends over about a second (a jump under reduced
 * motion): the lens, the width and the lift move together from the
 * camera's own projection, which the pipeline draws exactly at 0. Once out,
 * a venue without bloom unmounts the pipeline and the canvas draws the scene
 * directly again, at no extra cost.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import { PerspectiveCamera, Vector2, type Camera } from "three";
import {
    createSeatViewSource,
    mixLens,
    rectilinearHfovDeg,
    SEAT_VIEW_DEFAULTS,
    seatViewLook,
    supportsPostPipeline,
    type PostLens,
} from "@/view3d/core/post";
import { useView3dSceneStore, type View3dTier } from "./sceneStore";
import { useCameraStore } from "./camera/cameraStore";
import { seatLens } from "./camera/seatLens";
import { requestDraw } from "./drawWake";

/** How long seat view takes to blend in or out (ms), about a fly-to's length. */
export const SEAT_VIEW_BLEND_MS = 900;
/** Longest frame step the blend takes (ms): a draw after a pause doesn't skip it. */
const MAX_STEP_MS = 50;

/**
 * Source pixels per picture pixel at the middle (`SeatViewSettings.sharpness`).
 * High and Medium draw the middle as sharp as the photo camera; low draws 0.8
 * of that, about two-thirds of the pixels, as low already trades detail for
 * speed.
 */
export const SEAT_VIEW_SHARPNESS: Record<View3dTier, number> = {
    high: 1,
    medium: 1,
    low: 0.8,
};
/**
 * The most source pixels per screen (CSS) pixel at the middle. A HiDPI
 * screen drawn at 2x gets 1.5: sharper than a 1x screen still, and the
 * source then has fewer pixels than the canvas instead of 2.3 times as many.
 */
export const SEAT_VIEW_MAX_SOURCE_PER_CSS_PX = 1.5;

/** The source's sharpness for a quality tier and the canvas's pixel ratio. */
export function seatViewSharpness(
    quality: View3dTier,
    pixelRatio: number,
): number {
    return Math.min(
        SEAT_VIEW_SHARPNESS[quality],
        SEAT_VIEW_MAX_SOURCE_PER_CSS_PX / Math.max(1, pixelRatio),
    );
}

function prefersReducedMotion(): boolean {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

/** Smoothstep: the blend starts and ends gently. */
const ease = (u: number) => u * u * (3 - 2 * u);

export interface SeatViewState {
    /** Seat view should show now. */
    on: boolean;
    /** The pipeline must draw for seat view: on, or still blending out. */
    mounted: boolean;
    /** Called once the blend is all the way out. */
    onOut: () => void;
}

/**
 * Whether the renderer draws the Human eye lens: it needs half-float
 * targets, and WebGL drawn in software (always low quality) is too slow for
 * its big source, so the plain camera shows there.
 */
export function eyeLensDrawable(supported: boolean, softwareGl: boolean) {
    return supported && !softwareGl;
}

/** Whether seat view is on, and whether it still needs the pipeline. */
export function useSeatView(): SeatViewState {
    const gl = useThree((s) => s.gl);
    const supported = useMemo(() => supportsPostPipeline(gl), [gl]);
    const softwareGl = useView3dSceneStore((s) => s.softwareGl);
    const drawable = eyeLensDrawable(supported, softwareGl);
    const eyeLens = useCameraStore((s) => s.eyeLens);
    useEffect(() => {
        useCameraStore.getState()._setEyeLensDrawable(drawable);
    }, [drawable]);

    const on = drawable && eyeLens;
    const [mounted, setMounted] = useState(on);
    useEffect(() => {
        if (on) setMounted(true);
        requestDraw(SEAT_VIEW_BLEND_MS + 200);
    }, [on]);
    const onOut = useMemo(() => () => setMounted(false), []);
    return { on, mounted: mounted || on, onOut };
}

/**
 * The blend controller, for the component that draws the pipeline. Call
 * `step` once a drawn frame, before the pipeline renders: it moves the blend,
 * fits the source to the camera and returns the lens to draw with, or null
 * while the blend is all the way out (the camera's own view).
 */
export function useSeatViewLens(seat: SeatViewState): {
    step(camera: Camera): PostLens | null;
} {
    const gl = useThree((s) => s.gl);
    const quality = useView3dSceneStore((s) => s.tier);
    const pixelRatio = useThree((s) => s.viewport.dpr);
    const source = useMemo(
        () => createSeatViewSource(gl, { ...SEAT_VIEW_DEFAULTS }),
        [gl],
    );
    useEffect(() => {
        source.settings.sharpness = seatViewSharpness(quality, pixelRatio);
        requestDraw(500);
    }, [source, quality, pixelRatio]);
    useEffect(
        () => () => {
            seatLens.frame = null;
            source.dispose();
        },
        [source],
    );

    const seatRef = useRef(seat);
    seatRef.current = seat;
    const state = useRef({ blend: 0, lastMs: null as number | null });
    // Reused every frame.
    const scratch = useMemo(
        () => ({
            size: new Vector2(),
            look: seatViewLook(),
            lens: mixLens({ d: 0, s: 0 }, 0),
        }),
        [],
    );

    return useMemo(
        () => ({
            step(camera: Camera): PostLens | null {
                const st = state.current;
                const now = performance.now();
                const dt =
                    st.lastMs === null
                        ? 0
                        : Math.min(MAX_STEP_MS, now - st.lastMs);
                st.lastMs = now;
                const { on, onOut } = seatRef.current;
                let goal = on ? 1 : 0;
                // A lane cut changes the lens with the picture, in this frame: from the camera
                // store, which the cut set this frame, ahead of the render that updates `on`
                if (seatLens.snap) {
                    const cameras = useCameraStore.getState();
                    goal = cameras.eyeLens && cameras.eyeLensDrawable ? 1 : 0;
                    st.blend = goal;
                    seatLens.snap = false;
                }
                const delta = prefersReducedMotion()
                    ? 1
                    : dt / SEAT_VIEW_BLEND_MS;
                st.blend =
                    goal > st.blend
                        ? Math.min(goal, st.blend + delta)
                        : Math.max(goal, st.blend - delta);
                if (st.blend !== goal) requestDraw(100);

                if (!(camera instanceof PerspectiveCamera) || st.blend === 0) {
                    seatLens.frame = null;
                    if (!on) onOut();
                    return null;
                }
                const e = ease(st.blend);
                const s = source.settings;
                const photo = rectilinearHfovDeg(camera.fov, camera.aspect);
                s.hfovDeg = photo + (seatLens.hfovDeg - photo) * e;
                // The venue's lens; the width is the head's (the rig's zoom).
                const look = seatViewLook(
                    useView3dSceneStore.getState().kit?.seatView,
                    scratch.look,
                );
                const lens = mixLens(look, e, scratch.lens);
                s.d = lens.d;
                s.s = lens.s;
                s.lift = SEAT_VIEW_DEFAULTS.lift * e;
                const size = gl.getDrawingBufferSize(scratch.size);
                const out = source.update(
                    camera,
                    Math.max(1, size.x),
                    Math.max(1, size.y),
                );
                seatLens.frame = source.frame;
                return out;
            },
        }),
        [gl, source, scratch],
    );
}
