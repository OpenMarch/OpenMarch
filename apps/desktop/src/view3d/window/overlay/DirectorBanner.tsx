import { useEffect, useState } from "react";
import { FilmSlateIcon, HandIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import {
    backToCameras,
    laneCameraAt,
    useDirectorStore,
} from "../cinema/directorStore";
import { useCameraStore } from "../camera/cameraStore";
import { Panel } from "./Panel";
import { useCameraList } from "./useCameraList";

/** Each transition's name, as the Cameras lane's menu has it. */
const TRANSITION_NAME = {
    cut: "cameraLane.transition.cut",
    smooth: "cameraLane.transition.smooth",
    crossfade: "cameraLane.transition.crossfade",
    dip: "cameraLane.transition.dip",
} as const;

/** How often the banner reads which camera is on air, in milliseconds. */
const READ_MS = 200;

/** The lane's camera on air now, read a few times a second while Director Mode is on. */
function useCameraOnAir(on: boolean): string | null {
    const [cameraId, setCameraId] = useState<string | null>(null);
    useEffect(() => {
        if (!on) return;
        const read = () =>
            setCameraId(laneCameraAt(useView3dSyncStore.getState().showMs()));
        read();
        const timer = window.setInterval(read, READ_MS);
        return () => window.clearInterval(timer);
    }, [on]);
    return cameraId;
}

/**
 * Director Mode in the 3D View (fork #1519), at the top: which camera the view follows, or the
 * camera Preview looks through. Once the viewer moves the view by hand it reads Free view, with
 * **Back to cameras** (D) and **Update [camera] to this view**, which saves the view as the camera
 * on air so its cuts show it. Looking through a camera, or with no cuts yet, it offers **Cut here**,
 * which asks the editor to add the cut at its playhead.
 */
export default function DirectorBanner() {
    const { t } = useTranslate();
    const mode = useDirectorStore((s) => s.mode);
    const free = useDirectorStore((s) => s.free);
    const look = useDirectorStore((s) => s.look);
    const cuts = useDirectorStore((s) => s.cuts);
    const blocked = useView3dSyncStore((s) => s.director.cutBlocked);
    const activeCameraId = useCameraStore((s) => s.activeCameraId);
    const directing = useDirectorStore((s) => s.directing);
    const preview = useDirectorStore((s) => s.preview);
    const previewCamera = useDirectorStore(
        (s) => s.cuts.find((cut) => cut.cutId === s.preview?.cutId)?.cameraId,
    );
    const onAir = useCameraOnAir(mode);
    const list = useCameraList();
    if (!mode) return null;

    const nameOf = (id: string | null) => {
        const camera = id ? list.cameras.find((c) => c.id === id) : undefined;
        return camera ? list.label(camera) : t("cameraLane.missingCamera");
    };
    // Free view updates the camera it left: the one looked through, else the lane's on air
    const onAirCamera = list.cameras.find((c) => c.id === (look ?? onAir));
    // With no cuts yet, the first one can take the camera the view shows now
    const shownCamera =
        cuts.length === 0 && look === null
            ? list.cameras.find((c) => c.id === activeCameraId)
            : undefined;

    return (
        <Panel
            testId="view3d-director-banner"
            className="text-body min-w-0 gap-8 px-8 whitespace-nowrap"
        >
            {directing && preview && previewCamera !== undefined ? (
                <>
                    <FilmSlateIcon size={16} className="shrink-0" />
                    <span
                        data-testid="view3d-director-state"
                        data-state="previewing"
                        className="truncate"
                    >
                        {t("view3d.director.previewing", {
                            transition: t(TRANSITION_NAME[preview.transition]),
                            camera: nameOf(previewCamera),
                        })}
                    </span>
                </>
            ) : free ? (
                <>
                    <HandIcon size={16} className="shrink-0" />
                    <span data-testid="view3d-director-state" data-state="free">
                        {t("view3d.director.free")}
                    </span>
                    <Tip
                        label={t("view3d.director.backTooltip")}
                        action="view3dBackToCameras"
                        side="bottom"
                    >
                        <button
                            type="button"
                            data-testid="view3d-director-back"
                            onClick={backToCameras}
                            className="bg-accent text-text-invert flex items-center gap-6 rounded-full px-10 py-2"
                        >
                            {t("view3d.director.back")}
                        </button>
                    </Tip>
                    {onAirCamera && (
                        <Tip
                            label={t("view3d.director.updateTooltip", {
                                camera: list.label(onAirCamera),
                                count: cuts.filter(
                                    (cut) => cut.cameraId === onAirCamera.id,
                                ).length,
                            })}
                            side="bottom"
                        >
                            <button
                                type="button"
                                data-testid="view3d-director-update"
                                onClick={() => {
                                    list.setToCurrentView(onAirCamera.id);
                                    backToCameras();
                                }}
                                className="hover:bg-text/10 rounded-full px-10 py-2"
                            >
                                {t("view3d.director.update", {
                                    camera: list.label(onAirCamera),
                                })}
                            </button>
                        </Tip>
                    )}
                </>
            ) : (
                <>
                    <span
                        aria-hidden
                        className={
                            look === null && cuts.length > 0
                                ? "bg-red size-8 shrink-0 rounded-full"
                                : "bg-accent size-8 shrink-0 rounded-full"
                        }
                    />
                    <FilmSlateIcon size={16} className="shrink-0" />
                    <span
                        data-testid="view3d-director-state"
                        data-state={
                            look !== null
                                ? "looking"
                                : cuts.length > 0
                                  ? "following"
                                  : "empty"
                        }
                        className="truncate"
                    >
                        {look !== null
                            ? t("view3d.director.looking", {
                                  camera: nameOf(look),
                              })
                            : cuts.length > 0
                              ? t("view3d.director.following", {
                                    camera: nameOf(onAir),
                                })
                              : shownCamera
                                ? t("view3d.director.noCuts")
                                : t("view3d.director.noCutsPick")}
                    </span>
                    {look !== null && (
                        <CutButton
                            cameraId={look}
                            label={t("cameraLane.director.cutHere")}
                            tooltip={t("cameraLane.director.cutHereTooltip", {
                                camera: nameOf(look),
                            })}
                            reason={blocked.look}
                        />
                    )}
                    {shownCamera && (
                        <CutButton
                            cameraId={shownCamera.id}
                            label={t("cameraLane.director.cutToHere", {
                                camera: list.label(shownCamera),
                            })}
                            tooltip={t("cameraLane.director.cutHereTooltip", {
                                camera: list.label(shownCamera),
                            })}
                            reason={blocked.playhead}
                        />
                    )}
                </>
            )}
        </Panel>
    );
}

/**
 * Adds a cut to the camera at the editor's playhead, as Preview's **Cut to [camera] here** does. When
 * the editor says it can't, it stays in place, dimmed, and its tooltip says why.
 */
function CutButton({
    cameraId,
    label,
    tooltip,
    reason,
}: {
    cameraId: string;
    label: string;
    tooltip: string;
    reason: string | null;
}) {
    return (
        <Tip label={reason ?? tooltip} side="bottom">
            <button
                type="button"
                data-testid="view3d-director-cut"
                aria-disabled={reason !== null}
                onClick={() => {
                    if (reason === null)
                        window.view3d.requestDirectorCut(cameraId);
                }}
                className={clsx(
                    "bg-accent text-text-invert rounded-full px-10 py-2",
                    reason !== null && "opacity-50",
                )}
            >
                {label}
            </button>
        </Tip>
    );
}
