/**
 * The 3D View camera rig (P3.2, ui.md UI-1 and UI-3). Mounted inside the
 * scene's `<Canvas>`. It:
 *
 * - opens each venue on its default camera (the first in the show's own
 *   list, else `pressBox`, the gym's `geJudge`, else the kit's first) with a
 *   fly-in; a rebuild of the same venue (new params or quality) keeps the
 *   view;
 * - flies to a listed camera (`useView3dSceneStore().cameras`) on
 *   `useCameraStore().selectCamera(id)` and on keys 1–9, over 1.1 s with an
 *   upward arc, or jumps under reduced motion; a camera that follows a
 *   performer follows them instead, and goes to its saved place when they
 *   aren't drawn; jumps to a pose the overlay shows (`showPose`, typed
 *   camera settings);
 * - tells `useCameraStore().currentPose()` where the view is, for saving
 *   cameras;
 * - moves on drag and scroll as the viewer's control scheme says
 *   (`controlScheme.ts`): orbits (a flung drag coasts to a stop), grab-pans
 *   (the point pressed stays under the pointer: the ground, the stands or a
 *   performer, whichever is in front), zooms toward what's under the cursor
 *   on the wheel (eased) or a pinch; double-click moves the orbit center to
 *   the clicked spot; never below the ground; any of these clears the active
 *   camera;
 * - in pick-a-seat mode, raycasts the kit's `pickTargets`, snaps to the
 *   nearest seat row and flies to a seated eye looking at the focus; Esc
 *   cancels;
 * - draws through the Human eye lens (`../SeatView.tsx`) when the camera
 *   chosen has that lens type or the eye button turned it on
 *   (`cameraStore.eyeLens`), at the camera's eye width; `seatLens.ts` gives
 *   the ray each pixel shows, so picking matches the wide picture;
 * - at a camera whose type is Human eye, holds the eye still there: a drag,
 *   or a trackpad scroll, turns the head, the wheel or a pinch narrows or
 *   widens the eye (and saves that width to the camera), and a double-click
 *   turns the head to face that spot. Turning the eye button off, or
 *   choosing another camera, leaves the spot, and drags orbit, pan and zoom
 *   again. Human eye turned on with the button, or at a picked seat, only
 *   changes the picture;
 * - clears the crowd within `CROWD_CLEAR_RADIUS` of the camera on arrival;
 * - in pick-a-performer mode (`followStore.ts`, key P), follows the clicked
 *   performer: from behind (third person), or out of their eyes (point of
 *   view, key V) where drag looks around and scroll zooms
 *   (`followController.ts`); the third-person camera swings round as they
 *   turn, and the point of view shows their arms and instrument, unless the
 *   viewer turned those off. Panning, a double-click, a seat, a camera, the
 *   Director or a new venue ends it;
 * - while the Director is on (`cinema/directorStore.ts`, key D), puts the
 *   camera where its shot track says for the show time, on every drawn frame.
 *   It asks for no frames of its own: playback and scrubs already draw. Any
 *   of the viewer's moves above turns the Director off first, and the camera
 *   carries on from where it was.
 *
 * Camera state the overlay reads lives in `cameraStore.ts`.
 */
// cspell:ignore raycaster hfov
import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
    PerspectiveCamera,
    Raycaster,
    Vector2,
    Vector3,
    type Camera,
    type Vector3Tuple,
} from "three";
import type {
    CameraSeat,
    FieldFootprint,
    KitResult,
    VenueKitId,
} from "@/view3d/core/types";
import type { TimedCut, TransitionNow } from "@/cameraLane/cameraLaneModel";
import { cameraLens, clampEyeWidth } from "@/view3d/core/cameraList";
import {
    isEnclosedKit,
    previewCameraFor,
} from "@/view3d/core/kits/previewCamera";
import { CROWD_CLEAR_RADIUS, useView3dSceneStore } from "../sceneStore";
import { useCameraStore } from "./cameraStore";
import { RigController } from "./rigController";
import { canHold, groundHit, levelHit, wheelPixels } from "./inputMath";
import {
    projectToScreen,
    radiansPerPixel,
    seatLens,
    setRayFromScreen,
} from "./seatLens";
import { dragAction, wheelAction } from "./controlScheme";
import { viewAfterEdit } from "./viewAfterEdit";
import {
    povEyeZooms,
    seatZoomEcho,
    seatZoomSaved,
    seatZoomStarted,
    type SeatZoomSaves,
} from "./seatZoom";
import { requestDraw } from "../drawWake";
import { pickAlong } from "../scenePick";
import {
    cameraIndexForKey,
    easeInOutCubic,
    FLY_IN_OFFSET,
    MIN_EYE_Y,
    openingCamera,
    SEAT_FOV_DEG,
    SEATED_EYE,
    seatAim,
    lookLimits,
    ZOOM_PER_WHEEL,
} from "./rigMath";
import { seatViewLook } from "@/view3d/core/post/seatViewSource";
import { snapToSeatRows } from "./seatSnap";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useQuery } from "@tanstack/react-query";
import { cameraCutsQueryOptions } from "@/hooks/queries/useCameraCuts";
import { timedCuts } from "@/cameraLane/cameraLaneModel";
import {
    isLaneCutting,
    laneCutAt,
    laneTransitionAt,
    previewTransitionAt,
    backToCameras,
    useDirectorStore,
    whileLaneCuts,
    wideShotPose,
} from "../cinema/directorStore";
import {
    blendPoses,
    transitionPose,
    type TransitionPose,
} from "../cinema/transitionPose";
import { setPictureTransition } from "../cinema/pictureTransition";
import { useCinemaContext } from "../cinema/subjectPoints";
import { useLooksStore } from "../looksStore";
import { FOLLOW_KEY, framingOf, POV_KEY, useFollowStore } from "./followStore";
import { FollowController } from "./followController";
import { followTarget, type PerformerPose } from "./followMath";
import { installFollowTestApi } from "./followTestApi";
import {
    onPerformersMoved,
    performerPoseInto,
    pickPerformer,
} from "./performerTrack";

/** Pointer travel (px) under which a press counts as a click, for picking. */
const CLICK_SLOP_PX = 6;
/** Focus out of someone's eyes: where the look meets the ground, kept to this range (m). */
const POV_FOCUS_MIN_M = 1;
const POV_FOCUS_MAX_M = 60;
/** Input keeps the scene drawing this long (ms), covering eases and coasts that start from it. */
const INPUT_WAKE_MS = 1500;
/** Zoom per pinch delta unit (a trackpad pinch reports small deltas). */
const PINCH_ZOOM = 0.01;
/** The most one pinch event zooms (log of the ratio); Ctrl + a mouse wheel takes this path with big deltas. */
const PINCH_MAX_STEP = 0.3;
/**
 * Grab pan holds the point under the pointer only this close (m, along the
 * ground). Past it a few pixels cover a huge stretch of ground, so the drag
 * pans at its ordinary speed instead.
 */
const MAX_GRAB_DISTANCE = 250;
/** A wheel event at the same pointer position within this long (ms) zooms toward the same point. */
const ZOOM_POINT_REUSE_MS = 300;
/** A seat zoom saves the camera's eye width once the wheel or pinch has rested this long (ms). */
const EYE_WIDTH_SAVE_MS = 400;

function prefersReducedMotion(): boolean {
    return (
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
}

function isTypingTarget(target: EventTarget | null): boolean {
    if (!(target instanceof HTMLElement)) return false;
    return (
        target.isContentEditable ||
        ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName)
    );
}

const scratch = new Vector3();
const inCrowd: Vector3Tuple = [0, 0, 0];

/** `position` (world) in the crowd's kit-root frame, in a tuple reused by the next call. */
function toCrowdFrame(kit: KitResult, position: Vector3Tuple): Vector3Tuple {
    kit.root.worldToLocal(scratch.set(...position));
    return scratch.toArray(inCrowd);
}

/**
 * Hides the people nearest `position` (world), in the crowd's kit-root
 * frame, or shows everyone for null. Reads the scene store on arrival, so a
 * venue change mid-flight uses the new kit and crowd.
 */
export function clearCrowdAround(position: Vector3Tuple | null) {
    const { kit, crowd } = useView3dSceneStore.getState();
    if (!kit || !crowd) return;
    if (!position) return crowd.reset();
    crowd.clearAround(toCrowdFrame(kit, position), CROWD_CLEAR_RADIUS);
}

/**
 * Where a cut's camera (`seat`, or the wide shot without one) has the crowd
 * cleared: where it stands, or null, nowhere, when it moves with a performer.
 */
export const crowdSpot = (
    seat: CameraSeat | undefined,
    pose: TransitionPose,
): Vector3Tuple | null => (seat?.follow ? null : pose.position);

/**
 * Each frame of a crossfade: gives the camera fading in its own view of the
 * crowd, which `TransitionDraw` draws it with. The camera going out keeps
 * the crowd as it is, and the cut clears it for the new one.
 */
export function fadeCrowdIn(
    seat: CameraSeat | undefined,
    pose: TransitionPose,
) {
    const { kit, crowd } = useView3dSceneStore.getState();
    if (!kit || !crowd) return;
    const at = toCrowdFrame(kit, pose.position);
    const view = crowd.incoming();
    view.keepClear(seat?.follow ? null : at, CROWD_CLEAR_RADIUS);
    view.follow(at);
}

/**
 * `clearCrowdAround` for calling each frame: nothing happens until `position`
 * changes. A smooth move gives it the camera it leaves for the first half and
 * the one it goes to for the second, played or scrubbed either way. People
 * change at the halfway point, near the camera only when the two stand close
 * together.
 */
export function keepCrowdClear(position: Vector3Tuple | null) {
    const { kit, crowd } = useView3dSceneStore.getState();
    if (!kit || !crowd) return;
    crowd.keepClear(
        position && toCrowdFrame(kit, position),
        CROWD_CLEAR_RADIUS,
    );
}

/**
 * Where pick-a-seat puts the eye for a click at `ndc`: the seat-row point
 * nearest the ray's hit on `pickTargets`, at `SEATED_EYE` above the tread
 * under it. Null on a miss or in a kit without stands.
 */
export function pickSeatEye(
    kit: KitResult,
    camera: Camera,
    ndc: Vector2,
    raycaster = new Raycaster(),
): Vector3Tuple | null {
    if (kit.pickTargets.length === 0 || kit.seatRows.length === 0) return null;
    kit.root.updateMatrixWorld(true);
    setRayFromScreen(raycaster, ndc, camera);
    const hit = raycaster.intersectObjects(kit.pickTargets, true)[0];
    if (!hit) return null;
    const local = kit.root.worldToLocal(hit.point.clone());
    const snap = snapToSeatRows([local.x, local.y, local.z], kit.seatRows);
    if (!snap) return null;
    const seat = kit.root.localToWorld(new Vector3(...snap.point));
    // Seat rows sit on the tread in some kits and at bench height in others,
    // so find the tread right under the snapped point.
    raycaster.set(
        new Vector3(seat.x, seat.y + 2, seat.z),
        new Vector3(0, -1, 0),
    );
    raycaster.far = 4;
    const tread = raycaster.intersectObjects(kit.pickTargets, true)[0];
    raycaster.far = Infinity;
    const treadY = tread ? tread.point.y : seat.y;
    return [seat.x, treadY + SEATED_EYE, seat.z];
}

/**
 * The Human eye lens at a camera: how wide the eye sees (the camera's own
 * width, else the venue's, `KitResult.seatView`) and how far the head turns
 * there (`CameraSeat.look`). A picked seat has neither of its own.
 */
export function sitOptions(seat?: CameraSeat): {
    widthDeg: number;
    limits: ReturnType<typeof lookLimits>;
} {
    const kit = useView3dSceneStore.getState().kit;
    return {
        widthDeg: clampEyeWidth(
            seat?.eyeWidthDeg ?? seatViewLook(kit?.seatView).hfovDeg,
        ),
        limits: lookLimits(seat?.look),
    };
}

export interface CameraRigProps {
    /** Field footprint for immediate Frame-0 framing before the venue kit builds. */
    previewFootprint?: FieldFootprint;
    /** Target venue kit id before the kit finishes loading. */
    previewKitId?: VenueKitId | null;
}

/** Elevated press-box vantage computed from the target kit (or footprint fallback). */
function previewPoseFor(
    footprint: FieldFootprint,
    kitId?: VenueKitId | null,
): {
    position: Vector3Tuple;
    target: Vector3Tuple;
} {
    if (kitId) return previewCameraFor(kitId, footprint);
    const cx = (footprint.minX + footprint.maxX) / 2;
    const cz = (footprint.minZ + footprint.maxZ) / 2;
    const span = Math.max(
        footprint.maxX - footprint.minX,
        footprint.maxZ - footprint.minZ,
        30,
    );
    return {
        position: [
            cx,
            Math.max(18, span * 0.25),
            footprint.maxZ + Math.max(28, span * 0.48),
        ],
        target: [cx, 0, cz],
    };
}

// eslint-disable-next-line max-lines-per-function
export default function CameraRig({
    previewFootprint,
    previewKitId,
}: CameraRigProps = {}) {
    const camera = useThree((s) => s.camera);
    const gl = useThree((s) => s.gl);
    const kit = useView3dSceneStore((s) => s.kit);
    const kitId = useView3dSceneStore((s) => s.kitId);
    const pickMode = useCameraStore((s) => s.pickMode);
    const pickingPerformer = useFollowStore((s) => s.picking);
    /** True once the viewer has moved the camera manually before the first kit arrived. */
    const movedBeforeKitRef = useRef(false);
    /** True once the preview vantage has been placed on Frame 0. */
    const previewPlacedRef = useRef(false);

    const rig = useMemo(() => new RigController(camera), [camera]);
    const follow = useMemo(
        () =>
            new FollowController(rig, camera, {
                poseInto: performerPoseInto,
                setHidden: (id) => useFollowStore.getState()._setHidden(id),
                setHeadless: (id) => useFollowStore.getState()._setHeadless(id),
                // The camera lane cuts: a follow camera starts on its performer at once
                instant: () => prefersReducedMotion() || isLaneCutting(),
                turnWithPerformer: () =>
                    useFollowStore.getState().turnWithPerformer,
                showOwnBody: () => useFollowStore.getState().showOwnBody,
            }),
        [rig, camera],
    );
    // Where the follow aims now, for "Set to current view".
    useEffect(() => {
        const store = useFollowStore.getState();
        store._setFramingSource(() => follow.framing());
        return () => store._setFramingSource(null);
    }, [follow]);
    /** Stops following without moving the camera: something else takes it over. */
    const endFollowRef = useRef(() => {});
    endFollowRef.current = () => {
        follow.release();
        useFollowStore.getState().stop();
    };
    const shownKitIdRef = useRef<string | null>(null);

    // The Director's view of the show: who is where, and the picture's shape.
    const aspect = useThree((s) =>
        s.size.height > 0 ? s.size.width / s.size.height : 1,
    );
    const cinema = useCinemaContext(aspect);
    const cinemaRef = useRef(cinema);
    cinemaRef.current = cinema;
    // The camera lane's cuts in show time, read from the show (the editor writes them)
    const { beats } = useTimingObjects();
    const { data: storedCuts } = useQuery(cameraCutsQueryOptions());
    useEffect(() => {
        useDirectorStore
            .getState()
            .setCuts(timedCuts(storedCuts ?? [], beats ?? []));
    }, [storedCuts, beats]);
    /**
     * The cut the view was last put on, and the camera list it was found in: a new cut, or the
     * camera edited, puts the view on it again. Cleared when the lane stops.
     */
    const laneShownRef = useRef<{
        cutId: number;
        cameraId: string | null;
        cameras: readonly CameraSeat[];
        missing: boolean;
    } | null>(null);

    /** True while a camera starts following, so the follow doesn't clear the active camera. */
    const cameraFollowRef = useRef(false);
    const flyToSeat = (seat: CameraSeat, instantOverride?: boolean) => {
        // The picture's lens is the camera's type, wherever it is. It blends
        // in over the flight, so the flag and the width are set now.
        const eye = cameraLens(seat) === "eye";
        const sitAt = sitOptions(seat);
        useCameraStore.getState()._setEyeLens(eye);
        seatLens.hfovDeg = sitAt.widthDeg;
        if (seat.follow) {
            cameraFollowRef.current = true;
            try {
                useFollowStore
                    .getState()
                    .followMarcher(
                        seat.follow.marcherId,
                        seat.follow.mode,
                        seat.fovDeg,
                        framingOf(seat.follow),
                    );
            } finally {
                cameraFollowRef.current = false;
            }
            // Following started (the performer is drawn): it moves the camera.
            if (useFollowStore.getState().follow) {
                useCameraStore.getState()._setActive(seat.id);
                useCameraStore.getState()._setFocus(seat.focus ?? null);
                return;
            }
        }
        // A follow camera whose performer isn't drawn flies to where it was
        // saved, and is still the camera chosen.
        if (seat.follow) useCameraStore.getState()._setActive(seat.id);
        useCameraStore.getState()._setFocus(seat.focus ?? null);
        const aim = seatAim(seat);
        rig.flyTo(aim.position, aim.target, {
            nowMs: performance.now(),
            instant: instantOverride ?? prefersReducedMotion(),
            fovDeg: seat.fovDeg ?? SEAT_FOV_DEG,
            rollDeg: seat.rollDeg,
            onArrive: (position) => {
                clearCrowdAround(position);
                // At a Human eye camera the view stays at its spot and a
                // drag turns the head. A width typed, scrubbed or saved
                // during the flight was drawn there (`setEyeWidth`): the
                // head keeps it.
                if (eye)
                    rig.sit(aim.position, aim.target, {
                        ...sitAt,
                        widthDeg: seatLens.hfovDeg,
                    });
            },
        });
    };
    const flyToSeatRef = useRef(flyToSeat);
    flyToSeatRef.current = flyToSeat;
    /** Puts the Human eye lens at `widthDeg`: the head eases there at a seat; elsewhere it is drawn so. */
    const setEyeWidth = (widthDeg: number) => {
        const width = clampEyeWidth(widthDeg);
        if (!rig.setSeatFov(width)) seatLens.hfovDeg = width;
        requestDraw(INPUT_WAKE_MS);
    };
    const setEyeWidthRef = useRef(setEyeWidth);
    setEyeWidthRef.current = setEyeWidth;
    /**
     * Seat zooms at a listed camera not yet back from the show: the camera,
     * whether the wheel or pinch is still going (the save waits for it to
     * rest), and the widths saved, oldest first. The list's copy of a saved
     * width arrives after the eye may have moved on, so it mustn't pull the
     * eye back (`seatZoomEcho`).
     */
    const seatZoomRef = useRef<SeatZoomSaves | null>(null);

    const savedCameras = useView3dSceneStore((s) => s.savedCameras);

    // Frame the field immediately on Frame 0 before the venue kit finishes
    // building, starting at the target venue's exact opening seat (or saved
    // camera) so the stadium materializes cleanly around the view without
    // clipping through bleachers or upper decks. If a saved `view` camera
    // arrives before the kit mounts and the user hasn't moved, update to it.
    useEffect(() => {
        if (kit || !previewFootprint || movedBeforeKitRef.current) return;
        const saved = previewKitId
            ? savedCameras?.[previewKitId]?.list
            : undefined;
        const first = saved?.[0];
        if (first?.kind === "view") {
            previewPlacedRef.current = true;
            rig.jumpTo(
                first.position,
                first.target,
                first.fovDeg ?? SEAT_FOV_DEG,
                first.rollDeg,
            );
            requestDraw(250);
            return;
        }
        if (previewPlacedRef.current) return;
        previewPlacedRef.current = true;
        const pose = previewPoseFor(previewFootprint, previewKitId);
        rig.jumpTo(pose.position, pose.target);
        requestDraw(250);
    }, [kit, previewFootprint, previewKitId, savedCameras, rig]);

    // A new venue opens on its default camera. On initial launch, the preview
    // already sits at the opening seat (or keeps the viewer's own view if they
    // moved before the kit arrived). Enclosed venues settle directly at the
    // seat instead of flying in through exterior walls/roofs/bleachers.
    useEffect(() => {
        if (!kit || !kitId) return;
        const store = useCameraStore.getState();
        const { cameras, camerasCustomized } = useView3dSceneStore.getState();
        if (shownKitIdRef.current === kitId) {
            // Same venue rebuilt: keep the view.
            if (
                store.activeCameraId &&
                !cameras.some((c) => c.id === store.activeCameraId)
            )
                store._setActive(null);
            return;
        }
        const firstKit = shownKitIdRef.current === null;
        shownKitIdRef.current = kitId;
        if (firstKit && movedBeforeKitRef.current) {
            // The viewer already moved the camera while the venue was loading:
            // keep their view and just clear the crowd around them.
            const p = camera.position;
            clearCrowdAround([p.x, p.y, p.z]);
            return;
        }
        store.setPickMode(false);
        useFollowStore.getState().setPicking(false);
        whileLaneCuts(() => endFollowRef.current());
        // In Director Mode the cameras have the view: the frame puts the lane's camera on
        if (useDirectorStore.getState().directing) {
            laneShownRef.current = null;
            return;
        }
        const opening = openingCamera(cameras, camerasCustomized, kit.cameras);
        if (!opening) {
            store._setActive(null);
            return;
        }
        const { seat } = opening;
        const aim = seatAim(seat);
        const enclosed = isEnclosedKit(kitId);
        const alreadyAtSeat =
            firstKit &&
            previewPlacedRef.current &&
            camera.position.distanceTo(scratch.set(...aim.position)) < 2;
        if (!enclosed && (!firstKit || !previewPlacedRef.current)) {
            const start: Vector3Tuple = [
                seat.position[0] + FLY_IN_OFFSET[0],
                seat.position[1] + FLY_IN_OFFSET[1],
                seat.position[2] + FLY_IN_OFFSET[2],
            ];
            rig.jumpTo(start, kit.focus);
        }
        flyToSeatRef.current(
            seat,
            alreadyAtSeat || enclosed ? true : undefined,
        );
        store._setActive(opening.listed ? seat.id : null);
    }, [camera, kit, kitId, rig]);

    // An edit to the list that removes the active camera leaves a free view.
    useEffect(
        () =>
            useView3dSceneStore.subscribe((state, prev) => {
                // A venue rebuild is handled with the new kit above.
                if (state.cameras === prev.cameras || state.kit !== prev.kit)
                    return;
                const store = useCameraStore.getState();
                if (!store.activeCameraId) return;
                const seat = state.cameras.find(
                    (c) => c.id === store.activeCameraId,
                );
                if (!seat) {
                    store._setActive(null);
                    return;
                }
                // What the edit means for the view (`viewAfterEdit.ts`).
                const before = prev.cameras.find((c) => c.id === seat.id);
                const after = viewAfterEdit(before, seat);
                if (after === "keep") return;
                if (after === "chooseAgain") {
                    flyToSeatRef.current(seat);
                    return;
                }
                const eye = cameraLens(seat) === "eye";
                if (after === "becameOther" && store.eyeLens !== eye) {
                    store._setEyeLens(eye);
                    if (eye) setEyeWidthRef.current(sitOptions(seat).widthDeg);
                }
                if (rig.seated && !eye) {
                    rig.standUp();
                    requestDraw(INPUT_WAKE_MS);
                }
                // A new eye width: the eye eases to it where it is, unless
                // it is a seat zoom's own save coming back.
                if (
                    before &&
                    eye &&
                    before.eyeWidthDeg !== seat.eyeWidthDeg &&
                    !seatZoomEcho(
                        seatZoomRef.current,
                        seat.id,
                        sitOptions(seat).widthDeg,
                    )
                )
                    setEyeWidthRef.current(sitOptions(seat).widthDeg);
            }),
        [rig],
    );

    // Where the view is, for saving it as a camera.
    useEffect(() => {
        const store = useCameraStore.getState();
        store._setPoseSource(() => {
            rig.sync();
            const p = camera.position;
            return {
                position: [p.x, p.y, p.z],
                target: rig.lookAt,
                fovDeg:
                    camera instanceof PerspectiveCamera
                        ? camera.fov
                        : SEAT_FOV_DEG,
                rollDeg: rig.rollDeg,
            };
        });
        return () => store._setPoseSource(null);
    }, [camera, rig]);

    // How far the focus is: a set distance, the performer as they move, or
    // the point the camera looks at.
    useEffect(() => {
        const store = useCameraStore.getState();
        const pose: PerformerPose = {
            x: 0,
            y: 0,
            z: 0,
            heading: 0,
            height: 0,
            eye: [0, 0, 0],
            hasEye: false,
        };
        const eye = new Vector3();
        const look = new Vector3();
        store._setFocusSource(() => {
            const focus = useCameraStore.getState().focus;
            if (!focus) return null;
            camera.getWorldPosition(eye);
            const on = focus.on;
            if (on.kind === "distance") return on.meters;
            // Out of someone's eyes, the look-at point is a hand's width
            // ahead and their own body is at the lens: focus where the look
            // meets the ground instead.
            const followed = useFollowStore.getState().follow;
            if (
                followed?.mode === "pov" &&
                (on.kind === "lookAt" ||
                    (on.kind === "performer" &&
                        on.marcherId === followed.marcherId))
            ) {
                camera.getWorldDirection(look);
                return look.y < -0.01
                    ? Math.min(
                          POV_FOCUS_MAX_M,
                          Math.max(POV_FOCUS_MIN_M, eye.y / -look.y),
                      )
                    : POV_FOCUS_MAX_M;
            }
            const point =
                on.kind === "performer" && performerPoseInto(on.marcherId, pose)
                    ? followTarget(pose)
                    : rig.lookAt;
            return Math.max(
                0.1,
                eye.distanceTo(scratch.set(point[0], point[1], point[2])),
            );
        });
        return () => store._setFocusSource(null);
    }, [camera, rig]);

    // Following a performer: fly to them as the store says; one pick mode at
    // a time; a camera or the Director takes the view over.
    useEffect(() => {
        const unsubscribe = [
            useFollowStore.subscribe((state, prev) => {
                if (state.picking && !prev.picking)
                    useCameraStore.getState().setPickMode(false);
                if (state.follow === prev.follow) return;
                requestDraw(INPUT_WAKE_MS);
                const cameraStore = useCameraStore.getState();
                if (state.follow) {
                    // The lane's own cut to a follow camera keeps it playing
                    if (!isLaneCutting())
                        useDirectorStore.getState().setDirecting(false);
                    // Following from a camera keeps it the active camera,
                    // its focus and its lens type; P picks a plain camera.
                    if (!cameraFollowRef.current) {
                        cameraStore._setActive(null);
                        cameraStore._setFocus(null);
                        cameraStore._setEyeLens(false);
                    }
                } else if (cameraStore.activeCameraId !== null) {
                    // Stopping a follow camera leaves a free view.
                    const active = useView3dSceneStore
                        .getState()
                        .cameras.find(
                            (c) => c.id === cameraStore.activeCameraId,
                        );
                    if (active?.follow) cameraStore._setActive(null);
                }
                if (!follow.change(state.follow, performance.now()))
                    state.stop();
            }),
            useCameraStore.subscribe((state, prev) => {
                if (state.pickMode && !prev.pickMode)
                    useFollowStore.getState().setPicking(false);
                if (state._request && state._request !== prev._request)
                    endFollowRef.current();
            }),
            useDirectorStore.subscribe((state, prev) => {
                if (state.directing && !prev.directing) {
                    endFollowRef.current();
                    useCameraStore.getState()._setFocus(null);
                }
            }),
            // Keep up with the performer in the frame they moved.
            onPerformersMoved(() => follow.apply(performance.now())),
            installFollowTestApi(),
        ];
        return () => unsubscribe.forEach((u) => u());
    }, [follow]);

    // The camera dragged on the 2D field (#1207): a free view from there, as an orbit is.
    useEffect(
        () =>
            useView3dSyncStore.subscribe((state, prev) => {
                const move = state.cameraMove;
                if (!move || move === prev.cameraMove) return;
                endFollowRef.current();
                useDirectorStore.getState().setDirecting(false);
                const store = useCameraStore.getState();
                store.setPickMode(false);
                if (store.activeCameraId !== null) store._setActive(null);
                rig.jumpTo(move.position, move.target);
                requestDraw(INPUT_WAKE_MS);
            }),
        [rig],
    );

    // showPose() from the overlay: typed or scrubbed settings, shown at once.
    useEffect(
        () =>
            useCameraStore.subscribe((state, prev) => {
                const shown = state._shown;
                if (!shown || shown === prev._shown) return;
                endFollowRef.current();
                useDirectorStore.getState().setDirecting(false);
                const { pose } = shown;
                rig.jumpTo(
                    pose.position,
                    pose.target,
                    pose.fovDeg,
                    pose.rollDeg,
                );
                requestDraw(INPUT_WAKE_MS);
            }),
        [rig],
    );

    // showEyeWidth() from the overlay: a typed or scrubbed eye width, shown
    // at its camera.
    useEffect(
        () =>
            useCameraStore.subscribe((state, prev) => {
                const shown = state._eyeShown;
                if (!shown || shown === prev._eyeShown) return;
                const seat = useView3dSceneStore
                    .getState()
                    .cameras.find((c) => c.id === shown.id);
                if (!seat) return;
                if (state.activeCameraId === seat.id && state.eyeLens) {
                    setEyeWidthRef.current(shown.widthDeg);
                    return;
                }
                useCameraStore.getState()._setActive(seat.id);
                flyToSeatRef.current({ ...seat, eyeWidthDeg: shown.widthDeg });
            }),
        [],
    );

    // The eye button turned Human eye off: leave the spot, so drags orbit,
    // pan and zoom again from where the head looks.
    useEffect(
        () =>
            useCameraStore.subscribe((state, prev) => {
                if (state.eyeLens || !prev.eyeLens) return;
                if (rig.standUp()) requestDraw(INPUT_WAKE_MS);
            }),
        [rig],
    );

    // selectCamera() from the overlay.
    useEffect(
        () =>
            useCameraStore.subscribe((state, prev) => {
                if (!state._request || state._request === prev._request) return;
                const seat = useView3dSceneStore
                    .getState()
                    .cameras.find((c) => c.id === state._request!.id);
                if (seat) flyToSeatRef.current(seat);
            }),
        [],
    );

    // Crosshair while picking.
    useEffect(() => {
        const el = gl.domElement;
        el.style.cursor = pickMode || pickingPerformer ? "crosshair" : "";
        return () => {
            el.style.cursor = "";
        };
    }, [gl, pickMode, pickingPerformer]);

    // Pointer, wheel and keyboard input.
    useEffect(() => {
        const el = gl.domElement;
        const pointers = new Map<number, { x: number; y: number }>();
        let moved = 0;
        let pinch = 0;
        const raycaster = new Raycaster();

        const manualMove = () => {
            if (shownKitIdRef.current === null)
                movedBeforeKitRef.current = true;
            requestDraw(INPUT_WAKE_MS);
            // The camera is already where the Director had it, so the move
            // carries on from there.
            useDirectorStore.getState().setDirecting(false);
            // A free view keeps the lens it had.
            const store = useCameraStore.getState();
            if (store.activeCameraId !== null) store._setActive(null);
        };
        /** True while drags turn the head: the view sits at a Human eye camera and the lens is drawn. */
        const seatLook = () =>
            rig.seated &&
            !follow.active &&
            useCameraStore.getState().eyeLensShown();
        /** A head turn or a seat zoom: the view stays at its camera. */
        const lookMove = () => requestDraw(INPUT_WAKE_MS);
        /**
         * After a seat zoom: once the wheel or pinch rests, the listed
         * camera in view keeps the eye's new width (the same number as its
         * settings' Field of view). A picked seat isn't a camera.
         */
        let saveTimer: ReturnType<typeof setTimeout> | null = null;
        const seatZoomed = () => {
            lookMove();
            const id = useCameraStore.getState().activeCameraId;
            if (id === null) return;
            seatZoomRef.current = seatZoomStarted(seatZoomRef.current, id);
            if (saveTimer) clearTimeout(saveTimer);
            saveTimer = setTimeout(() => {
                saveTimer = null;
                const store = useCameraStore.getState();
                const width = rig.seatGoalFovDeg;
                if (store.activeCameraId !== id || width === null) {
                    seatZoomRef.current = null;
                    return;
                }
                const saved = clampEyeWidth(width);
                seatZoomRef.current = seatZoomSaved(
                    seatZoomRef.current,
                    id,
                    saved,
                );
                store._eyeWidthZoomed(id, saved);
            }, EYE_WIDTH_SAVE_MS);
        };
        /**
         * Out of a performer's eyes with Human eye, scroll and pinch narrow
         * or widen the eye. From behind them they move the camera in and
         * out as usual.
         */
        const povEyeZoom = (ratio: number): boolean => {
            if (
                !povEyeZooms(
                    useFollowStore.getState().follow?.mode,
                    useCameraStore.getState().eyeLensShown(),
                )
            )
                return false;
            seatLens.hfovDeg = clampEyeWidth(seatLens.hfovDeg * ratio);
            requestDraw(INPUT_WAKE_MS);
            return true;
        };
        /** Radians a pixel of drag turns the head: the scene follows the pointer. */
        const lookPerPx = () =>
            radiansPerPixel(el.getBoundingClientRect().width, camera);
        const focus = () => useView3dSceneStore.getState().focus;
        const scheme = () => useView3dSceneStore.getState().controlScheme;

        /** The camera's ray through a client position, from its current pose. */
        const rayAt = (
            clientX: number,
            clientY: number,
        ): { o: Vector3Tuple; d: Vector3Tuple } => {
            const rect = el.getBoundingClientRect();
            const ndc = new Vector2(
                ((clientX - rect.left) / rect.width) * 2 - 1,
                -((clientY - rect.top) / rect.height) * 2 + 1,
            );
            rig.sync();
            setRayFromScreen(raycaster, ndc, camera);
            const { origin, direction } = raycaster.ray;
            return {
                o: [origin.x, origin.y, origin.z],
                d: [direction.x, direction.y, direction.z],
            };
        };

        /**
         * The nearest surface along a ray: a performer, the stands (the
         * kit's `pickTargets`) or the ground, whichever it meets first. Null
         * for the sky. The ground alone would see through the stands to the
         * ground behind them. Reads the raycaster `rayAt` set up.
         */
        const surfaceAlong = (
            o: Vector3Tuple,
            d: Vector3Tuple,
        ): Vector3Tuple | null => {
            let t = pickAlong(o, d);
            const kit = useView3dSceneStore.getState().kit;
            if (kit && kit.pickTargets.length > 0) {
                const hit = raycaster.intersectObjects(
                    kit.pickTargets,
                    true,
                )[0];
                if (hit && (t === null || hit.distance < t)) t = hit.distance;
            }
            const ground = groundHit(o, d);
            if (ground) {
                const tg = Math.hypot(
                    ground[0] - o[0],
                    ground[1] - o[1],
                    ground[2] - o[2],
                );
                if (t === null || tg < t) t = tg;
            }
            if (t === null) return null;
            return [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
        };
        /** The nearest surface under a client position (see `surfaceAlong`). */
        const surfaceAt = (
            clientX: number,
            clientY: number,
        ): Vector3Tuple | null => {
            const { o, d } = rayAt(clientX, clientY);
            return surfaceAlong(o, d);
        };

        /**
         * True while `point` is still drawn under the client position
         * (within a pixel). A zoom that backed away from the target
         * instead of about the point moves it off the pointer.
         */
        const underPointer = (
            point: Vector3Tuple,
            clientX: number,
            clientY: number,
        ): boolean => {
            rig.sync();
            const rect = el.getBoundingClientRect();
            const v = projectToScreen(point, camera);
            if (!v) return false;
            const x = rect.left + ((v[0] + 1) / 2) * rect.width;
            const y = rect.top + ((1 - v[1]) / 2) * rect.height;
            return Math.hypot(x - clientX, y - clientY) <= 1;
        };
        /**
         * The last zoom point, kept while the pointer stays put: zooming
         * keeps that point under the pointer, so the next wheel event would
         * find it again, and raycasting the stands on every event costs a
         * few ms in the big venues. Any press or key drops it.
         */
        let lastZoom: {
            x: number;
            y: number;
            atMs: number;
            point: Vector3Tuple;
        } | null = null;
        /**
         * The point to zoom toward under a client position: the surface
         * there, or, looking at the sky, the point at the orbit's distance
         * along the ray.
         */
        const zoomPointAt = (
            clientX: number,
            clientY: number,
        ): Vector3Tuple => {
            const now = performance.now();
            if (
                lastZoom &&
                lastZoom.x === clientX &&
                lastZoom.y === clientY &&
                now - lastZoom.atMs < ZOOM_POINT_REUSE_MS &&
                underPointer(lastZoom.point, clientX, clientY)
            ) {
                lastZoom.atMs = now;
                return lastZoom.point;
            }
            let point = surfaceAt(clientX, clientY);
            if (!point) {
                const { o, d } = rayAt(clientX, clientY);
                const t = rig.spherical.radius;
                point = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
            }
            lastZoom = { x: clientX, y: clientY, atMs: now, point };
            return point;
        };

        /** The surface under a client position, if a grab pan can hold it (`canHold`). */
        const grabAt = (
            clientX: number,
            clientY: number,
        ): Vector3Tuple | null => {
            const { o, d } = rayAt(clientX, clientY);
            const hit = surfaceAlong(o, d);
            return hit && canHold(o, d, hit, MAX_GRAB_DISTANCE) ? hit : null;
        };
        /**
         * Where the pointer is now at the held point's height, while it can
         * still be held: the pan moves the camera level, so the held point
         * stays on this plane, and putting it here keeps it under the
         * pointer.
         */
        const heldAt = (
            clientX: number,
            clientY: number,
            held: Vector3Tuple,
        ): Vector3Tuple | null => {
            const { o, d } = rayAt(clientX, clientY);
            const hit = levelHit(o, d, held[1]);
            return hit && canHold(o, d, hit, MAX_GRAB_DISTANCE) ? hit : null;
        };
        /** The point held by a pan drag, or null while the drag pans at its ordinary speed. */
        let grab: Vector3Tuple | null = null;
        let orbiting = false;

        const onPointerDown = (e: PointerEvent) => {
            lastZoom = null;
            el.setPointerCapture?.(e.pointerId);
            pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
            moved = 0;
            rig.stopMotion();
            orbiting = false;
            grab =
                dragAction(scheme(), e) === "pan" &&
                !rig.flying &&
                !seatLook() &&
                !follow.active
                    ? grabAt(e.clientX, e.clientY)
                    : null;
            if (pointers.size === 2) {
                const [a, b] = [...pointers.values()];
                pinch = Math.hypot(a.x - b.x, a.y - b.y);
                grab = null;
            }
        };
        const onPointerMove = (e: PointerEvent) => {
            const p = pointers.get(e.pointerId);
            if (!p) return;
            const dx = e.clientX - p.x;
            const dy = e.clientY - p.y;
            p.x = e.clientX;
            p.y = e.clientY;
            moved += Math.abs(dx) + Math.abs(dy);
            if (dx === 0 && dy === 0) return;
            let changed: boolean;
            // Looking around (a performer's eyes, a seat) takes the view from the camera lane too
            if (follow.pov || seatLook())
                useDirectorStore.getState().setDirecting(false);
            if (follow.pov) {
                // Out of a performer's eyes: drag looks around, pinch zooms.
                if (pointers.size >= 2) {
                    const [a, b] = [...pointers.values()];
                    const d = Math.hypot(a.x - b.x, a.y - b.y);
                    changed =
                        pinch > 0 &&
                        d > 0 &&
                        (povEyeZoom(pinch / d) || follow.zoomRatio(pinch / d));
                    pinch = d;
                } else changed = follow.lookDrag(dx, dy);
                if (changed) requestDraw(INPUT_WAKE_MS);
                return;
            }
            if (seatLook()) {
                // At a seat every drag turns the head, and a pinch zooms the eye.
                if (pointers.size >= 2) {
                    const [a, b] = [...pointers.values()];
                    const d = Math.hypot(a.x - b.x, a.y - b.y);
                    const zoomed =
                        pinch > 0 && d > 0 && rig.seatZoom(pinch / d);
                    pinch = d;
                    if (zoomed) seatZoomed();
                    return;
                }
                const k = lookPerPx();
                if (rig.lookBy(dx * k, dy * k)) lookMove();
                return;
            }
            if (pointers.size >= 2) {
                const [a, b] = [...pointers.values()];
                const d = Math.hypot(a.x - b.x, a.y - b.y);
                changed = pinch > 0 && d > 0 && rig.zoomRatio(pinch / d);
                pinch = d;
                // Following, the view stays on the performer: no pan.
                if (!follow.active)
                    changed = rig.pan(dx * 0.5, dy * 0.5, focus()) || changed;
            } else if (dragAction(scheme(), e) === "pan") {
                // Panning away from the performer stops following them,
                // once it is a drag and not a click with a little jitter.
                if (follow.active) {
                    if (moved < CLICK_SLOP_PX) return;
                    endFollowRef.current();
                }
                const now = grab ? heldAt(e.clientX, e.clientY, grab) : null;
                // Once the held point can't follow the pointer, finish the
                // press without it, or coming back would snap to it.
                if (!now) grab = null;
                changed =
                    grab && now
                        ? rig.grabPan(grab, now, focus())
                        : rig.pan(dx, dy, focus());
            } else {
                // The orbit moves the ground, so a pan resumed in this press
                // can't grab the point it held before.
                grab = null;
                changed = rig.orbitDrag(dx, dy, performance.now());
                orbiting = orbiting || changed;
            }
            if (changed) manualMove();
        };
        const onPointerUp = (e: PointerEvent) => {
            const had = pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = 0;
            if (orbiting && pointers.size === 0) rig.release(performance.now());
            orbiting = false;
            grab = null;
            if (!had || e.button !== 0) return;
            const store = useCameraStore.getState();
            const followStore = useFollowStore.getState();
            if (followStore.picking && moved < CLICK_SLOP_PX) {
                const { o, d } = rayAt(e.clientX, e.clientY);
                const id = pickPerformer(o, d);
                if (id !== null) followStore.followMarcher(id);
                return;
            }
            const looks = useLooksStore.getState();
            if (looks.open && !store.pickMode && moved < CLICK_SLOP_PX) {
                const { o, d } = rayAt(e.clientX, e.clientY);
                const id = pickPerformer(o, d);
                if (id !== null)
                    looks.pick([id], e.shiftKey || e.metaKey || e.ctrlKey);
                return;
            }
            const current = useView3dSceneStore.getState().kit;
            if (!store.pickMode || moved >= CLICK_SLOP_PX || !current) return;
            const rect = el.getBoundingClientRect();
            const ndc = new Vector2(
                ((e.clientX - rect.left) / rect.width) * 2 - 1,
                -((e.clientY - rect.top) / rect.height) * 2 + 1,
            );
            rig.sync();
            const eye = pickSeatEye(current, camera, ndc, raycaster);
            if (!eye) return;
            endFollowRef.current();
            store.setPickMode(false);
            store._setActive(null);
            useDirectorStore.getState().setDirecting(false);
            // A picked seat keeps the lens the view had, at the venue's width.
            seatLens.hfovDeg = sitOptions().widthDeg;
            rig.flyTo(eye, [...current.focus], {
                nowMs: performance.now(),
                instant: prefersReducedMotion(),
                onArrive: clearCrowdAround,
            });
        };
        const onPointerCancel = (e: PointerEvent) => {
            pointers.delete(e.pointerId);
            if (pointers.size < 2) pinch = 0;
            orbiting = false;
            grab = null;
        };
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const action = wheelAction(scheme(), e);
            let changed: boolean;
            if (follow.pov || seatLook())
                useDirectorStore.getState().setDirecting(false);
            if (follow.pov) {
                // Out of a performer's eyes: scroll zooms or looks around.
                if (action === "pinch") {
                    const step =
                        wheelPixels(e.deltaY, e.deltaMode) * PINCH_ZOOM;
                    const ratio = Math.exp(
                        Math.max(
                            -PINCH_MAX_STEP,
                            Math.min(PINCH_MAX_STEP, step),
                        ),
                    );
                    changed = povEyeZoom(ratio) || follow.zoomRatio(ratio);
                } else if (action === "zoom") {
                    const pixels = wheelPixels(e.deltaY, e.deltaMode);
                    changed =
                        povEyeZoom(Math.exp(pixels * ZOOM_PER_WHEEL)) ||
                        follow.zoomWheel(pixels);
                } else
                    changed = follow.lookDrag(
                        -wheelPixels(e.deltaX, e.deltaMode),
                        -wheelPixels(e.deltaY, e.deltaMode),
                    );
                if (changed) requestDraw(INPUT_WAKE_MS);
                return;
            }
            if (seatLook()) {
                lastZoom = null;
                if (action === "pinch" || action === "zoom") {
                    const step =
                        action === "pinch"
                            ? Math.max(
                                  -PINCH_MAX_STEP,
                                  Math.min(
                                      PINCH_MAX_STEP,
                                      wheelPixels(e.deltaY, e.deltaMode) *
                                          PINCH_ZOOM,
                                  ),
                              )
                            : wheelPixels(e.deltaY, e.deltaMode) *
                              ZOOM_PER_WHEEL;
                    if (rig.seatZoom(Math.exp(step))) seatZoomed();
                    return;
                }
                // A trackpad scroll turns the head as a drag would.
                const k = lookPerPx();
                changed = rig.lookBy(
                    -wheelPixels(e.deltaX, e.deltaMode) * k,
                    -wheelPixels(e.deltaY, e.deltaMode) * k,
                );
                if (changed) lookMove();
                return;
            }
            // Following, zoom closes in on the performer, not the cursor.
            const zoomPoint = (x: number, y: number) =>
                follow.active ? null : zoomPointAt(x, y);
            if (action === "pinch") {
                const step = wheelPixels(e.deltaY, e.deltaMode) * PINCH_ZOOM;
                changed = rig.zoomRatioAt(
                    Math.exp(
                        Math.max(
                            -PINCH_MAX_STEP,
                            Math.min(PINCH_MAX_STEP, step),
                        ),
                    ),
                    zoomPoint(e.clientX, e.clientY),
                );
            } else if (action !== "zoom") {
                // The view moves under a still pointer: aim the next zoom afresh.
                lastZoom = null;
                // natural scrolling: moving the fingers right gives a negative
                // deltaX; orbit and pan as if the fingers dragged the scene
                const dx = -wheelPixels(e.deltaX, e.deltaMode);
                const dy = -wheelPixels(e.deltaY, e.deltaMode);
                if (action === "pan" && follow.active) endFollowRef.current();
                changed =
                    action === "pan"
                        ? rig.pan(dx, dy, focus())
                        : rig.orbit(dx, dy);
            } else {
                // A sideways-only swipe has nothing to zoom by.
                if (e.deltaY === 0) return;
                changed = rig.zoomWheelAt(
                    wheelPixels(e.deltaY, e.deltaMode),
                    zoomPoint(e.clientX, e.clientY),
                    performance.now(),
                );
            }
            if (changed) manualMove();
        };
        const onDoubleClick = (e: MouseEvent) => {
            // Inside a performer's eyes there is no spot to center on.
            if (follow.pov) return;
            const hit = surfaceAt(e.clientX, e.clientY);
            if (!hit || rig.flying) return;
            // A new center ends following.
            endFollowRef.current();
            // At a seat, look at the spot instead of moving there.
            if (seatLook()) {
                if (rig.turnHeadTo(hit)) lookMove();
                return;
            }
            // The spot itself becomes the center, at its own height (a seat
            // up in the stands too), and the camera shifts with it, keeping
            // its angle and distance, above the ground.
            const p = camera.position;
            const t = rig.target;
            const target: Vector3Tuple = [...hit];
            rig.flyTo(
                [
                    p.x + target[0] - t[0],
                    Math.max(MIN_EYE_Y, p.y + target[1] - t[1]),
                    p.z + target[2] - t[2],
                ],
                target,
                {
                    nowMs: performance.now(),
                    instant: prefersReducedMotion(),
                },
            );
            manualMove();
        };
        const onContextMenu = (e: Event) => e.preventDefault();
        const onKeyDown = (e: KeyboardEvent) => {
            lastZoom = null;
            if (e.defaultPrevented || isTypingTarget(e.target)) return;
            if (e.ctrlKey || e.metaKey || e.altKey) return;
            const store = useCameraStore.getState();
            const followStore = useFollowStore.getState();
            if (e.key === "Escape") {
                if (store.pickMode) {
                    store.setPickMode(false);
                    e.preventDefault();
                } else if (followStore.picking) {
                    followStore.setPicking(false);
                    e.preventDefault();
                }
                // Backing out of following is the overlay's, after its panels.
                return;
            }
            if (e.key.toUpperCase() === FOLLOW_KEY) {
                if (e.repeat || e.shiftKey) return;
                e.preventDefault();
                followStore.setPicking(!followStore.picking);
                return;
            }
            if (e.key.toUpperCase() === POV_KEY) {
                if (e.repeat || e.shiftKey || !followStore.follow) return;
                e.preventDefault();
                followStore.toggleMode();
                return;
            }
            // Director Mode's Free view: back to the cameras
            if (e.key === "d" || e.key === "D") {
                if (e.repeat || e.shiftKey) return;
                if (!useDirectorStore.getState().free) return;
                e.preventDefault();
                backToCameras();
                return;
            }
            const index = cameraIndexForKey(e.key);
            const { cameras } = useView3dSceneStore.getState();
            const seat = index === null ? undefined : cameras[index];
            if (!seat) return;
            e.preventDefault();
            store.selectCamera(seat.id);
        };

        el.addEventListener("pointerdown", onPointerDown);
        el.addEventListener("pointermove", onPointerMove);
        el.addEventListener("pointerup", onPointerUp);
        el.addEventListener("pointercancel", onPointerCancel);
        el.addEventListener("wheel", onWheel, { passive: false });
        el.addEventListener("contextmenu", onContextMenu);
        el.addEventListener("dblclick", onDoubleClick);
        window.addEventListener("keydown", onKeyDown);
        return () => {
            el.removeEventListener("pointerdown", onPointerDown);
            el.removeEventListener("pointermove", onPointerMove);
            el.removeEventListener("pointerup", onPointerUp);
            el.removeEventListener("pointercancel", onPointerCancel);
            el.removeEventListener("wheel", onWheel);
            el.removeEventListener("contextmenu", onContextMenu);
            el.removeEventListener("dblclick", onDoubleClick);
            window.removeEventListener("keydown", onKeyDown);
            if (saveTimer) clearTimeout(saveTimer);
        };
    }, [gl, camera, rig, follow]);

    /** The smooth move being played, so its start is set up once. */
    const smoothRef = useRef<number | null>(null);
    /**
     * Plays a smooth move this frame: the rig glides from the outgoing camera's pose to the
     * incoming one's, roll included. At its start the lens and its width go to the incoming
     * camera's, blending in over the move. False when either camera can't be placed now; the cut
     * then plays as a cut.
     */
    const smoothMove = (
        transition: TransitionNow,
        cameras: readonly CameraSeat[],
        showMs: number,
        playing: boolean,
    ): boolean => {
        const ctx = cinemaRef.current;
        const from = transitionPose(
            transition.from.cameraId,
            cameras,
            showMs,
            ctx,
        );
        const to = transitionPose(transition.to.cameraId, cameras, showMs, ctx);
        if (!from || !to) return false;
        setPictureTransition(null);
        const seatOf = (cut: TimedCut) =>
            cameras.find((c) => c.id === cut.cameraId);
        const incoming = seatOf(transition.to);
        keepCrowdClear(
            transition.t < 0.5
                ? crowdSpot(seatOf(transition.from), from)
                : crowdSpot(incoming, to),
        );
        if (smoothRef.current !== transition.to.cutId) {
            smoothRef.current = transition.to.cutId;
            whileLaneCuts(() => {
                endFollowRef.current();
                const store = useCameraStore.getState();
                store._setEyeLens(!!incoming && cameraLens(incoming) === "eye");
                if (incoming) seatLens.hfovDeg = sitOptions(incoming).widthDeg;
                store._setFocus(incoming?.focus ?? null);
            });
        }
        const shown = blendPoses(from, to, easeInOutCubic(transition.t));
        rig.jumpTo(shown.position, shown.target, shown.fovDeg, shown.rollDeg);
        // The cut is put on again, as a cut, when the move ends
        laneShownRef.current = null;
        if (playing) requestDraw(100);
        return true;
    };

    // Runs before the scene's own frame work, so `kit.onFrame` (roof
    // hiding) sees this frame's camera.
    useFrame(() => {
        const now = performance.now();
        const showMs = useView3dSyncStore.getState().showMs();
        // A transition between two cuts (fork #1524). A crossfade keeps the outgoing cut on and
        // draws the incoming camera over it (`TransitionDraw`); a dip shows the outgoing cut, then
        // the incoming one from the black midpoint, lens and all, under the black; a smooth move
        // glides the rig from one to the other
        // A transition pointed at in Preview's cut menu plays on a loop instead (`previewLoop.ts`)
        const preview = previewTransitionAt(now);
        const transition: TransitionNow | null = preview
            ? preview.transition === "cut"
                ? null
                : (preview as TransitionNow)
            : laneTransitionAt(showMs);
        const cameras = useView3dSceneStore.getState().cameras;
        const playing =
            !!preview || useView3dSyncStore.getState().clock?.playing === true;
        let onCut: TimedCut | null =
            preview?.transition === "cut"
                ? preview.t >= 0.5
                    ? preview.to
                    : preview.from
                : null;
        if (preview?.transition === "cut") requestDraw(100);
        if (transition?.transition === "smooth") {
            if (smoothMove(transition, cameras, showMs, playing)) return;
        } else if (transition?.transition === "dip") {
            const t = transition.t;
            onCut = t >= 0.5 ? transition.to : transition.from;
            setPictureTransition({
                kind: "dip",
                amount: 1 - Math.abs(2 * t - 1),
            });
            if (playing) requestDraw(100);
        } else if (transition?.transition === "crossfade") {
            onCut = transition.from;
            const pose = transitionPose(
                transition.to.cameraId,
                cameras,
                showMs,
                cinemaRef.current,
            );
            const incoming = cameras.find(
                (camera) => camera.id === transition.to.cameraId,
            );
            setPictureTransition(
                pose && {
                    kind: "crossfade",
                    amount: transition.t,
                    pose,
                    eyeWidthDeg:
                        incoming &&
                        cameraLens(incoming) === "eye" &&
                        useCameraStore.getState().eyeLensDrawable
                            ? sitOptions(incoming).widthDeg
                            : null,
                    focuses: !!incoming?.focus,
                },
            );
            // A camera in the stands fades in from a clear seat, as it does once on
            if (pose) fadeCrowdIn(incoming, pose);
            if (playing) requestDraw(100);
        } else setPictureTransition(null);
        if (transition?.transition !== "smooth") smoothRef.current = null;
        const cut = onCut ?? laneCutAt(showMs);
        if (!cut) {
            laneShownRef.current = null;
            seatLens.snap = false;
        } else {
            const cameras = useView3dSceneStore.getState().cameras;
            const shown = laneShownRef.current;
            if (
                !shown ||
                shown.cutId !== cut.cutId ||
                shown.cameraId !== cut.cameraId ||
                shown.cameras !== cameras
            ) {
                const seat = cameras.find((c) => c.id === cut.cameraId);
                // The picture changes at once at a cut, its lens too
                const eye = !!seat && cameraLens(seat) === "eye";
                if (eye !== useCameraStore.getState().eyeLens)
                    seatLens.snap = true;
                whileLaneCuts(() => {
                    endFollowRef.current();
                    if (seat) flyToSeatRef.current(seat, true);
                    else {
                        // A missing camera: a wide shot, as a free view
                        const store = useCameraStore.getState();
                        store._setActive(null);
                        store._setFocus(null);
                        store._setEyeLens(false);
                    }
                });
                // On a performer now: the last camera's seat fills again
                if (seat?.follow && useFollowStore.getState().follow)
                    clearCrowdAround(null);
                laneShownRef.current = {
                    cutId: cut.cutId,
                    cameraId: cut.cameraId,
                    cameras,
                    missing: !seat,
                };
            }
            const ctx = cinemaRef.current;
            if (laneShownRef.current?.missing && ctx) {
                const pose = wideShotPose(showMs, ctx);
                keepCrowdClear(pose.position);
                // Also ends a fly-to or a coast the lane interrupted.
                rig.jumpTo(pose.position, pose.target, pose.fovDeg);
                return;
            }
        }
        follow.apply(now);
        rig.update(now);
        if (rig.seated) seatLens.hfovDeg = rig.seatFovDeg;
        if (rig.moving || follow.easing) requestDraw(100);
    }, -1);

    // Leave the store clean when the window's scene goes away.
    useEffect(
        () => () => {
            const store = useCameraStore.getState();
            store._setActive(null);
            store.setPickMode(false);
            store._setEyeLens(false);
            useDirectorStore.getState().setDirecting(false);
            const followStore = useFollowStore.getState();
            followStore.setPicking(false);
            followStore.stop();
            followStore._setHidden(null);
            followStore._setHeadless(null);
        },
        [],
    );

    return null;
}
