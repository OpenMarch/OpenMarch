import { useEffect, useMemo, useRef, useState } from "react";
import { VideoCameraIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import { useShallow } from "zustand/react/shallow";
import { worldToPixels, type FieldProperties } from "@openmarch/core";
import {
    useDirectorMode,
    useDirectorModeStore,
} from "@/cameraLane/directorModeStore";
import { useDirectorCameras } from "@/cameraLane/useDirectorCameras";
import { transitionAt, type TimedCut } from "@/cameraLane/cameraLaneModel";
import { previewT } from "@/cameraLane/previewLoop";
import { easeInOutCubic } from "@/view3d/window/camera/rigMath";
import type { LaneCamera } from "@/cameraLane/useVenueCameraNames";
import { SEAT_FOV_DEG } from "@/view3d/window/camera/rigMath";
import { followAim, type FollowAim } from "@/cameraLane/followAim";
import { useFieldFacing } from "@/cues/useFieldFacing";
import type { EditorCues } from "@/cues/useShowCues";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import { useIsPlaying } from "@/context/IsPlayingContext";
import {
    fieldBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { playbackBeat } from "@/timeline/positionBuffer";
import { getLivePlaybackPosition } from "@/components/timeline/audio/AudioPlayer";
import { CHIP_CLASS, CHIP_PX } from "../HeldRolesChip";
import { fieldToElement, useFieldViewStore } from "../fieldView";
import { cameraWedge } from "./cameraWedge";

/** How far inside the field's edge a camera off the view is drawn, in CSS pixels. */
const INSET = 22;
/** The 3D View's usual picture shape, for how wide each camera's wedge is. */
const ASPECT = 16 / 9;

/**
 * Director Mode's cameras on the field (fork #1519): every 3D View camera of the venue where it
 * stands. Pointing at one, here or in the camera list, shows a wedge over the ground it sees, and
 * so does looking through it; the rest stay small icons, named only when on air, looked through
 * or pointed at. The camera on air is lit red, as a TV switcher's tally; the one looked through
 * has a ring. A click looks through the camera while paused, or cuts
 * to it on the count playing (`useDirectorCameras`). A camera standing off the view (a press box
 * in the stands) is drawn at the view's edge, toward where it stands. A camera that follows a
 * performer goes with them, as the 3D View has it, paused and playing (`useFollowAims`).
 */
export default function CameraSwitcher({
    fieldProperties,
    showCues,
}: {
    fieldProperties: FieldProperties;
    /** The field's one cue compile, for which way followed performers face */
    showCues: EditorCues | null;
}) {
    const director = useDirectorMode();
    const shown = useDirectorModeStore((s) => s.shown.fieldCameras);
    return director && shown ? (
        <Switcher fieldProperties={fieldProperties} showCues={showCues} />
    ) : null;
}

/** How far a follow camera moves, in meters, before the field draws it again. */
const AIM_STEP_M = 0.1;

/** Whether any camera in `next` stands or looks a step away from where `drawn` has it. */
function movedFrom(
    drawn: ReadonlyMap<string, FollowAim>,
    next: ReadonlyMap<string, FollowAim>,
): boolean {
    if (drawn.size !== next.size) return true;
    const far = (a: readonly number[], b: readonly number[]) =>
        Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!) >= AIM_STEP_M;
    for (const [id, aim] of next) {
        const was = drawn.get(id);
        if (
            !was ||
            far(was.position, aim.position) ||
            far(was.target, aim.target)
        )
            return true;
    }
    return false;
}

/**
 * Where each camera that follows a performer stands and looks now, by camera id: at the playhead,
 * and every frame while the show plays.
 */
function useFollowAims(
    cameras: readonly LaneCamera[] | null,
    showCues: EditorCues | null,
    fieldProperties: FieldProperties,
): ReadonlyMap<string, FollowAim> {
    const followers = useMemo(
        () => (cameras ?? []).filter((camera) => camera.follow),
        [cameras],
    );
    const facing = useFieldFacing(showCues, followers.length > 0);
    const countGrid = useTimingObjects()?.countGrid;
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    const version = useTimelineResolverStore((s) => s.version);
    const [aims, setAims] = useState<ReadonlyMap<string, FollowAim>>(
        () => new Map(),
    );
    useEffect(() => {
        if (followers.length === 0) {
            setAims(new Map());
            return;
        }
        let drawnAims: ReadonlyMap<string, FollowAim> = new Map();
        const aimAt = (beat: number) => {
            const resolver = useTimelineResolverStore.getState().resolver;
            if (!resolver) return;
            const next = new Map<string, FollowAim>();
            for (const camera of followers) {
                const follow = camera.follow!;
                // A performer deleted since: the camera stays where it was saved
                if (!resolver.marcherIds().includes(follow.marcherId)) continue;
                const at = resolver.positionAt(follow.marcherId, beat);
                next.set(
                    camera.id,
                    followAim(
                        follow,
                        at,
                        facing?.degreesAt(follow.marcherId, beat) ?? null,
                        fieldProperties,
                    ),
                );
            }
            // While the show plays this runs every frame: draw again only once a camera moved
            if (!movedFrom(drawnAims, next)) return;
            drawnAims = next;
            setAims(next);
        };
        if (isPlaying && countGrid) {
            let frame = 0;
            const tick = () => {
                aimAt(
                    playbackBeat(countGrid, getLivePlaybackPosition() * 1000),
                );
                frame = requestAnimationFrame(tick);
            };
            tick();
            return () => cancelAnimationFrame(frame);
        }
        let drawn = fieldBeat(useTimelineSelectionStore.getState());
        aimAt(drawn);
        return useTimelineSelectionStore.subscribe((state) => {
            const at = fieldBeat(state);
            if (at === drawn) return;
            drawn = at;
            aimAt(at);
        });
    }, [followers, facing, countGrid, isPlaying, version, fieldProperties]);
    return aims;
}

/** A camera as the field draws it. */
interface ShownCamera {
    readonly camera: LaneCamera;
    readonly wedge: string | null;
    readonly chip: { x: number; y: number };
}

function Switcher({
    fieldProperties,
    showCues,
}: {
    fieldProperties: FieldProperties;
    showCues: EditorCues | null;
}) {
    const { t } = useTranslate();
    const { cameras, onAir, look, pick, isPlaying, timed } =
        useDirectorCameras();
    const aims = useFollowAims(cameras, showCues, fieldProperties);
    const hover = useDirectorModeStore((s) => s.hover);
    const setHover = useDirectorModeStore((s) => s.setHover);
    const view = useFieldViewStore(
        useShallow((s) => ({
            panX: s.panX,
            panY: s.panY,
            zoom: s.zoom,
            width: s.width,
            height: s.height,
        })),
    );

    const shown = useMemo<ShownCamera[]>(() => {
        const inside = (v: number, size: number) =>
            Math.min(Math.max(v, INSET), Math.max(INSET, size - INSET));
        return (cameras ?? []).map((camera) => {
            // A follow camera stands where its performer is now; until they're placed, where saved
            const aim = aims.get(camera.id);
            const [px, py, pz] = aim?.position ?? camera.position;
            const [tx, ty, tz] = aim?.target ?? camera.target;
            const length = Math.hypot(tx - px, ty - py, tz - pz) || 1;
            const w = cameraWedge(
                {
                    position: [px, py, pz],
                    direction: [
                        (tx - px) / length,
                        (ty - py) / length,
                        (tz - pz) / length,
                    ],
                    fov: camera.fovDeg ?? SEAT_FOV_DEG,
                    aspect: ASPECT,
                },
                fieldProperties,
            );
            // A camera looking straight down has no wedge: it stands where it is
            const ground = w
                ? w.apex
                : worldToPixels(fieldProperties, { x: px, z: pz });
            const standing = fieldToElement(view, ground.x, ground.y);
            const wedge = w
                ? [w.apex, w.left, w.right]
                      .map((p) => fieldToElement(view, p.x, p.y))
                      .map((p) => `${p.x},${p.y}`)
                      .join(" ")
                : null;
            return {
                camera,
                wedge,
                chip: {
                    x: inside(standing.x, view.width),
                    y: inside(standing.y, view.height),
                },
            };
        });
    }, [cameras, aims, fieldProperties, view]);

    if (shown.length === 0) return null;
    const chipOf = (id: string | null) =>
        shown.find((s) => s.camera.id === id)?.chip ?? null;

    return (
        <div
            className="pointer-events-none absolute inset-0 z-20 overflow-hidden"
            data-testid="fieldCameraSwitcher"
        >
            {/* Only the camera pointed at or looked through shows what it sees */}
            <svg className="absolute inset-0 h-full w-full">
                {shown.map(
                    ({ camera, wedge }) =>
                        wedge &&
                        (camera.id === hover || camera.id === look) && (
                            <polygon
                                key={camera.id}
                                points={wedge}
                                data-testid={`fieldCameraView-${camera.id}`}
                                className="fill-accent stroke-accent"
                                fillOpacity={0.14}
                                strokeOpacity={0.7}
                                strokeWidth={1}
                            />
                        ),
                )}
            </svg>
            <SmoothMovePath
                timed={timed}
                isPlaying={isPlaying}
                chipOf={chipOf}
            />
            {shown.map(({ camera, chip }) => {
                const on = camera.id === onAir;
                const looking = camera.id === look;
                const named = on || looking || camera.id === hover;
                const label = isPlaying
                    ? on
                        ? t("cameraLane.field.onAir", { camera: camera.name })
                        : t("cameraLane.field.cutTo", { camera: camera.name })
                    : looking
                      ? t("cameraLane.director.stopLooking", {
                            camera: camera.name,
                        })
                      : t("cameraLane.director.lookThrough", {
                            camera: camera.name,
                        });
                return (
                    <div
                        key={camera.id}
                        className="absolute flex -translate-x-1/2 -translate-y-1/2 flex-col items-center gap-2"
                        style={{ left: chip.x, top: chip.y }}
                    >
                        <Tip label={label} side="top">
                            <button
                                type="button"
                                // Named by the camera, on air marked apart from its red color;
                                // pressed while looked through (playing, a click cuts instead)
                                aria-label={camera.name}
                                aria-current={on ? "true" : undefined}
                                aria-pressed={isPlaying ? undefined : looking}
                                data-testid={`fieldCameraSwitcher-${camera.id}`}
                                data-state={on ? "on" : "off"}
                                data-looking={looking ? "true" : "false"}
                                // Keeps the field's keys where they were
                                onPointerDown={(e) => {
                                    e.preventDefault();
                                    e.stopPropagation();
                                }}
                                onClick={() => pick(camera.id)}
                                onPointerEnter={() => setHover(camera.id)}
                                onPointerLeave={() => setHover(null)}
                                onFocus={() => setHover(camera.id)}
                                onBlur={() => setHover(null)}
                                className={clsx(
                                    "shadow-modal pointer-events-auto flex size-24 items-center justify-center rounded-full border-2",
                                    on
                                        ? "bg-red border-bg-1 text-white"
                                        : "bg-bg-1 text-accent border-accent hover:bg-accent/15",
                                    looking &&
                                        "ring-accent ring-offset-bg-1 ring-2 ring-offset-2",
                                )}
                            >
                                <VideoCameraIcon
                                    size={14}
                                    weight={on ? "fill" : "regular"}
                                />
                            </button>
                        </Tip>
                        {named && (
                            <span
                                className={clsx(
                                    CHIP_CLASS,
                                    on && "text-text font-medium",
                                )}
                                style={{ fontSize: CHIP_PX }}
                            >
                                {camera.name}
                            </span>
                        )}
                    </div>
                );
            })}
        </div>
    );
}

/**
 * A smooth move from above (fork #1524): while one plays, or is previewed from a cut's menu
 * (`previewLoop.ts`), a dashed path runs from the outgoing camera to the incoming one, and a marker
 * travels it in step with the 3D View. The marker moves without React, every frame.
 */
function SmoothMovePath({
    timed,
    isPlaying,
    chipOf,
}: {
    timed: readonly TimedCut[];
    isPlaying: boolean;
    chipOf: (cameraId: string | null) => { x: number; y: number } | null;
}) {
    const preview = useDirectorModeStore((s) => s.preview);
    const [move, setMove] = useState<{
        from: string | null;
        to: string | null;
    } | null>(null);
    const marker = useRef<SVGCircleElement>(null);
    const chipOfRef = useRef(chipOf);
    chipOfRef.current = chipOf;
    useEffect(() => {
        const now = (): { from: TimedCut; to: TimedCut; t: number } | null => {
            if (preview?.transition === "smooth") {
                const i = timed.findIndex((c) => c.cutId === preview.cutId);
                return i > 0
                    ? {
                          from: timed[i - 1]!,
                          to: timed[i]!,
                          t: previewT(
                              performance.now() - preview.startedAt,
                              preview.durationMs,
                          ),
                      }
                    : null;
            }
            if (!isPlaying) return null;
            const running = transitionAt(
                timed,
                getLivePlaybackPosition() * 1000,
            );
            return running?.transition === "smooth" ? running : null;
        };
        if (preview?.transition !== "smooth" && !isPlaying) {
            setMove(null);
            return;
        }
        let frame = 0;
        const tick = () => {
            const running = now();
            setMove((was) =>
                !running
                    ? null
                    : was?.from === running.from.cameraId &&
                        was.to === running.to.cameraId
                      ? was
                      : {
                            from: running.from.cameraId,
                            to: running.to.cameraId,
                        },
            );
            const a = running && chipOfRef.current(running.from.cameraId);
            const b = running && chipOfRef.current(running.to.cameraId);
            if (running && a && b && marker.current) {
                const e = easeInOutCubic(running.t);
                marker.current.setAttribute(
                    "cx",
                    String(a.x + (b.x - a.x) * e),
                );
                marker.current.setAttribute(
                    "cy",
                    String(a.y + (b.y - a.y) * e),
                );
            }
            frame = requestAnimationFrame(tick);
        };
        tick();
        return () => cancelAnimationFrame(frame);
    }, [preview, isPlaying, timed]);
    const a = move && chipOf(move.from);
    const b = move && chipOf(move.to);
    if (!a || !b) return null;
    return (
        <svg
            className="pointer-events-none absolute inset-0 h-full w-full"
            data-testid="fieldSmoothMove"
        >
            <defs>
                <marker
                    id="field-smooth-move-arrow"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="7"
                    markerHeight="7"
                    orient="auto-start-reverse"
                >
                    <path d="M0,0 L10,5 L0,10 z" className="fill-accent" />
                </marker>
            </defs>
            <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                className="stroke-accent"
                strokeWidth={2}
                strokeDasharray="6 5"
                markerEnd="url(#field-smooth-move-arrow)"
            />
            <circle
                ref={marker}
                cx={a.x}
                cy={a.y}
                r={7}
                className="fill-accent stroke-bg-1"
                strokeWidth={2}
            />
        </svg>
    );
}
