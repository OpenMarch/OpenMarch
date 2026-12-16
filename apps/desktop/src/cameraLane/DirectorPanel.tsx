import {
    EyeIcon,
    EyeSlashIcon,
    FilmSlateIcon,
    VideoCameraIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { useEffect, useRef } from "react";
import View3dButton from "@/components/toolbar/View3dButton";
import { Tip } from "@/components/ui/Tip";
import { useView3dWindowStore } from "@/stores/View3dWindowStore";
import { useDirectorMode, useDirectorModeStore } from "./directorModeStore";
import { useDirectorCameras, useLookEndsOnMove } from "./useDirectorCameras";

/**
 * Director Mode's camera list (fork #1519), at the field's top left in Preview: the venue's 3D View
 * cameras in order, the one on air lit red, each with how many cuts show it. Clicking a camera
 * looks through it in the 3D View while paused, and cuts to it while the show plays. Looking
 * through stages the camera, as a switcher's preview: **Cut to [camera] here**, under the list and
 * in the 3D View's banner, adds the cut at the playhead. Pointing at a camera shows what it sees on the field. The eyes in its heading show or hide the cameras on the field and
 * the Cameras lane.
 */
/** Adds the cuts the 3D View's banner asks for, with the list's own Cut here. */
function useCutsFrom3d(cutTo: (cameraId: string) => void) {
    const cutToRef = useRef(cutTo);
    cutToRef.current = cutTo;
    useEffect(
        () =>
            useDirectorModeStore.subscribe((state, prev) => {
                const ask = state.cutRequest;
                if (ask && ask !== prev.cutRequest)
                    cutToRef.current(ask.cameraId);
            }),
        [],
    );
}

export default function DirectorPanel() {
    const director = useDirectorMode();
    return director ? <Panel /> : null;
}

function Panel() {
    const { t } = useTranslate();
    useLookEndsOnMove();
    const {
        cameras,
        onAir,
        look,
        isPlaying,
        cutCounts,
        cutHereReason,
        cutReason,
        pick,
        cutTo,
    } = useDirectorCameras();
    const lookCamera = look
        ? (cameras?.find((camera) => camera.id === look) ?? null)
        : null;
    const lookReason = lookCamera ? cutReason(lookCamera.id) : null;
    useCutsFrom3d(cutTo);
    // The 3D View's banner greys its Cut here for the same reasons
    const setCutBlocked = useDirectorModeStore((s) => s.setCutBlocked);
    useEffect(() => {
        setCutBlocked({ playhead: cutHereReason, look: lookReason });
    }, [cutHereReason, lookReason, setCutBlocked]);
    const shown = useDirectorModeStore((s) => s.shown);
    const setShown = useDirectorModeStore((s) => s.setShown);
    const setHover = useDirectorModeStore((s) => s.setHover);
    const windowOpen = useView3dWindowStore((s) => s.open);

    const eye = (
        part: "fieldCameras" | "lane",
        showLabel: string,
        hideLabel: string,
    ) => {
        const on = shown[part];
        // The tooltip says what a click does; the name stays the visible text, pressed or not
        return (
            <Tip label={on ? hideLabel : showLabel} side="bottom">
                <button
                    type="button"
                    aria-pressed={on}
                    data-testid={`director-show-${part}`}
                    onClick={() => setShown(part, !on)}
                    className={clsx(
                        "hover:bg-text/10 focus-visible:outline-accent flex items-center gap-4 rounded-full px-6 py-2 outline-hidden focus-visible:outline-2",
                        on ? "text-text" : "text-text-subtitle",
                    )}
                >
                    {on ? <EyeIcon size={14} /> : <EyeSlashIcon size={14} />}
                    <span className="text-sub">
                        {part === "fieldCameras"
                            ? t("cameraLane.director.fieldCameras")
                            : t("cameraLane.director.laneEye")}
                    </span>
                </button>
            </Tip>
        );
    };

    return (
        <section
            aria-label={t("cameraLane.director.panel")}
            data-testid="director-panel"
            className="border-stroke bg-modal backdrop-blur-32 rounded-6 shadow-modal text-text pointer-events-auto absolute top-12 left-12 z-30 flex w-[16rem] flex-col border p-4"
            onPointerDown={(e) => e.stopPropagation()}
        >
            <header className="flex items-center gap-6 px-6 py-4">
                <FilmSlateIcon size={14} className="text-accent shrink-0" />
                <h2 className="text-body flex-1 font-medium">
                    {t("cameraLane.director.panel")}
                </h2>
            </header>
            <div className="flex flex-wrap gap-2 px-2 pb-4">
                {eye(
                    "fieldCameras",
                    t("cameraLane.director.showFieldCameras"),
                    t("cameraLane.director.hideFieldCameras"),
                )}
                {eye(
                    "lane",
                    t("cameraLane.director.showLane"),
                    t("cameraLane.director.hideLane"),
                )}
            </div>
            {!windowOpen && (
                <div
                    data-testid="director-open-3d"
                    className="bg-fg-1 rounded-6 mx-2 mb-4 flex flex-col items-start gap-6 p-8"
                >
                    <p className="text-sub text-text-subtitle">
                        {t("cameraLane.director.open3d")}
                    </p>
                    <View3dButton />
                </div>
            )}
            {cameras === null ? (
                <p className="text-sub text-text-subtitle px-8 py-4">
                    {t("cameraLane.reason.loading")}
                </p>
            ) : cameras.length === 0 ? (
                <p className="text-sub text-text-subtitle px-8 py-4">
                    {t("cameraLane.reason.noCameras")}
                </p>
            ) : (
                <ul className="flex flex-col">
                    {cameras.map((camera) => {
                        const on = camera.id === onAir;
                        const looking = camera.id === look;
                        const count = cutCounts.get(camera.id) ?? 0;
                        const label = isPlaying
                            ? t("cameraLane.field.cutTo", {
                                  camera: camera.name,
                              })
                            : looking
                              ? t("cameraLane.director.stopLooking", {
                                    camera: camera.name,
                                })
                              : t("cameraLane.director.lookThrough", {
                                    camera: camera.name,
                                });
                        return (
                            <li
                                key={camera.id}
                                onPointerEnter={() => setHover(camera.id)}
                                onPointerLeave={() => setHover(null)}
                                onFocus={() => setHover(camera.id)}
                                onBlur={() => setHover(null)}
                                data-testid={`director-camera-${camera.id}`}
                                data-state={on ? "on" : "off"}
                                data-looking={looking ? "true" : "false"}
                                className={clsx(
                                    "rounded-4 flex items-center",
                                    looking && "bg-accent/15",
                                )}
                            >
                                <Tip label={label} side="right">
                                    <button
                                        type="button"
                                        // Named by the camera; pressed while looked through. Playing, a
                                        // click cuts instead, so it isn't a toggle then
                                        aria-pressed={
                                            isPlaying ? undefined : looking
                                        }
                                        onClick={() => pick(camera.id)}
                                        className="hover:bg-text/10 rounded-4 focus-visible:outline-accent flex min-w-0 flex-1 items-center gap-6 px-6 py-4 text-left outline-hidden focus-visible:outline-2"
                                    >
                                        <span
                                            aria-hidden
                                            className={clsx(
                                                "size-8 shrink-0 rounded-full",
                                                on ? "bg-red" : "bg-stroke",
                                            )}
                                        />
                                        <VideoCameraIcon
                                            size={14}
                                            className={clsx(
                                                "shrink-0",
                                                looking
                                                    ? "text-accent"
                                                    : "text-text-subtitle",
                                            )}
                                        />
                                        <span className="text-body truncate">
                                            {camera.name}
                                        </span>
                                        {on && (
                                            <span className="sr-only">
                                                {t("cameraLane.director.onAir")}
                                            </span>
                                        )}
                                        {count > 0 && (
                                            <span className="text-sub text-text-subtitle ml-auto shrink-0">
                                                {t(
                                                    "cameraLane.director.cutCount",
                                                    {
                                                        count,
                                                    },
                                                )}
                                            </span>
                                        )}
                                    </button>
                                </Tip>
                            </li>
                        );
                    })}
                </ul>
            )}
            {!isPlaying && lookCamera ? (
                // Looking through a camera stages it; the cut goes in only from here (or the 3D View)
                <div className="flex flex-col gap-4 px-4 pt-6 pb-4">
                    <Tip
                        label={t("cameraLane.director.cutHereTooltip", {
                            camera: lookCamera.name,
                        })}
                        side="bottom"
                        disabled={lookReason !== null}
                    >
                        <button
                            type="button"
                            data-testid="director-cut-here"
                            onClick={() => cutTo(lookCamera.id)}
                            disabled={lookReason !== null}
                            className="bg-accent text-text-invert text-body hover:bg-accent/90 rounded-full px-10 py-4 disabled:opacity-50"
                        >
                            {t("cameraLane.director.cutToHere", {
                                camera: lookCamera.name,
                            })}
                        </button>
                    </Tip>
                    {lookReason !== null && (
                        <p
                            data-testid="director-cut-here-reason"
                            className="text-sub text-text-subtitle px-4"
                        >
                            {lookReason}
                        </p>
                    )}
                </div>
            ) : (
                <p className="text-sub text-text-subtitle px-8 pt-6 pb-4">
                    {isPlaying
                        ? t("cameraLane.director.hintPlaying")
                        : t("cameraLane.director.hintPaused")}
                </p>
            )}
        </section>
    );
}
