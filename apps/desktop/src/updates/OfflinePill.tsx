import { useEffect, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { CheckIcon, WarningCircleIcon } from "@phosphor-icons/react";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { Tip } from "@/components/ui/Tip";
import type { OfflineUse } from "@/global/updates";
import { useWebWelcomeStore } from "@/stores/WebWelcomeStore";
import { useWelcomeFlowStore } from "@/stores/WelcomeFlowStore";
import { ProgressRing } from "./UpdatePill";
import { useUpdateState } from "./useUpdateState";

const READY_SHOWS_MS = 5_000;

/** Said once per page: the start page and the editor each have a title bar */
let saidReady = false;

const readyKey = ({ threeD }: { threeD: boolean }) =>
    threeD ? "offline.pill.ready" : "offline.pill.readyExcept3d";

/**
 * The web editor's first download, beside the version in the title bar: a ring with its
 * percentage in the tooltip, a few seconds of "ready" once it's done, or what went wrong until a
 * retry works. Nothing on later visits, and nothing in the desktop app.
 */
export default function OfflinePill() {
    const offline = useUpdateState()?.offline;
    const ready = offline?.kind === "ready" && offline.justFinished;
    return (
        <>
            {/* Always there, so a screen reader announces what appears in it */}
            <span role="status" className="sr-only">
                {offline?.kind === "failed" && (
                    <T keyName="offline.pill.failed" />
                )}
                {ready && <T keyName={readyKey(offline)} />}
            </span>
            <VisiblePill offline={offline} />
        </>
    );
}

function VisiblePill({ offline }: { offline: OfflineUse | undefined }) {
    const { t } = useTranslate();
    // The dialog itself waits for the welcome flow, which leaves the title bar in view
    const flowShowing = useWelcomeFlowStore((state) => state.showing);
    const welcomeOpen =
        useWebWelcomeStore((state) => state.open) && !flowShowing;
    const [readyOver, setReadyOver] = useState(saidReady);
    const justFinished = offline?.kind === "ready" && !!offline.justFinished;

    // The welcome dialog covers the title bar on a first visit: wait until it can be seen
    useEffect(() => {
        if (!justFinished || welcomeOpen || readyOver) return;
        const timer = setTimeout(() => {
            saidReady = true;
            setReadyOver(true);
        }, READY_SHOWS_MS);
        return () => clearTimeout(timer);
    }, [justFinished, welcomeOpen, readyOver]);

    if (offline?.kind === "downloading") {
        const percent = Math.floor(offline.percent);
        const label = t("offline.pill.downloading", { percent });
        return (
            <Tip label={label} side="bottom">
                <span
                    role="progressbar"
                    aria-label={label}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    data-testid="offline-pill"
                    data-phase="downloading"
                    className="titlebar-button touch:size-44 touch:justify-center flex items-center px-4 py-2"
                >
                    <ProgressRing percent={percent} />
                </span>
            </Tip>
        );
    }
    if (justFinished && !readyOver)
        return (
            <span
                aria-hidden
                data-testid="offline-pill"
                data-phase="ready"
                className="text-sub text-accent flex items-center gap-6 px-8 py-2 leading-none"
            >
                <CheckIcon size={14} />
                <T keyName={readyKey(offline)} />
            </span>
        );
    if (offline?.kind !== "failed") return null;
    return (
        <Popover.Root>
            <Popover.Trigger asChild>
                <button
                    type="button"
                    aria-label={t("offline.pill.failed")}
                    data-testid="offline-pill"
                    data-phase="failed"
                    className="titlebar-button text-sub text-red focus-visible:ring-red touch:size-44 touch:justify-center touch:px-0 flex cursor-pointer items-center gap-6 rounded-full px-8 py-2 leading-none outline-hidden duration-150 ease-out focus-visible:ring-2"
                >
                    <WarningCircleIcon size={14} />
                    <span aria-hidden className="touch:hidden">
                        <T keyName="offline.pill.failed" />
                    </span>
                </button>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    side="bottom"
                    align="start"
                    sideOffset={8}
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex w-[22rem] flex-col items-start gap-12 select-text",
                    )}
                >
                    <p className="text-body text-text">
                        <T keyName="offline.failedBody" />
                    </p>
                    <Button
                        size="compact"
                        variant="primary"
                        onClick={() => void window.electron.updates.check()}
                    >
                        <T keyName="updates.action.retry" />
                    </Button>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
