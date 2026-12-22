import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { getButtonClassName } from "@openmarch/ui";
import { RobotIcon } from "@phosphor-icons/react";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { openSettingsAt } from "@/settings/openSettingsAt";
import { AGENTS_TURN_OFF_CHANNEL } from "@/settings/settingsChannels";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { selectPage } from "@/stores/SelectedPageStore";
import {
    MENU_HISTORY_CHANNEL,
    type MenuHistoryLabels,
} from "@/global/menuActions";
import type { HistoryStep } from "@/db-functions/historySteps";
import { useAgentPlaybackStore } from "./agentPlaybackStore";
import {
    AgentRequestCardBody,
    AgentRequestNoticeBanner,
} from "./AgentRequestCard";
import { shortAgentName } from "./agentName";
import {
    clearAgentRequests,
    EXPIRED_NOTE_MS,
    useAgentRequestStore,
} from "./agentRequestStore";
import AgentRevertDrawer from "./AgentRevertDrawer";
import { useAgentRevertStore } from "./agentRevertStore";
import { agentDisplayName } from "./runAgentCall";
import {
    hasAgentSteps,
    historyActionLabel,
    useHistorySteps,
} from "./historyLabels";
import type { AgentsActivityEvent } from "./settingsProtocol";

/**
 * The editor's agent pill in the title bar (ADR 0022 §2 "What the person sees", "Agent history").
 * While agents are calling it names which agent is at work, and it stays while the show has any
 * agent step, so the person can always see what an agent changed. Its popover lists the show's
 * recent steps, newest first, each marked as the agent's or "You", with a way to turn the server
 * off and a link to Settings › Experimental. Edit ▸ Recent Changes and the palette open the same
 * list. It also tells the Edit menu what
 * Undo and Redo would do, named. Desktop only.
 */

/** How long the pill stays after the last call ends, when the show has no agent step, in ms */
const LINGER_MS = 5000;
/** The most steps the list shows */
const LIST_MAX = 50;

const pillButton = `${getButtonClassName({ variant: "secondary", size: "compact" })} text-body`;

/** "2 min ago", in the app's language */
function useAgo(): (madeAt: number) => string {
    const { t } = useTranslate();
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30_000);
        return () => clearInterval(timer);
    }, []);
    return (madeAt) => {
        const seconds = Math.max(0, Math.round((now - madeAt) / 1000));
        if (seconds < 45) return t("agents.history.justNow");
        const minutes = Math.round(seconds / 60);
        if (minutes < 60)
            return t("agents.history.minutesAgo", { count: minutes });
        return t("agents.history.hoursAgo", {
            count: Math.round(minutes / 60),
        });
    };
}

function StepRow({ step, undone }: { step: HistoryStep; undone: boolean }) {
    const { t } = useTranslate();
    const ago = useAgo();
    const who = step.actor.kind === "agent" ? step.actor.name : t("agents.you");
    const content = (
        <>
            <span className="flex min-w-0 flex-col">
                <span className="text-body truncate">
                    {step.label ?? t("agents.history.unnamed")}
                </span>
                <span className="text-sub text-text-subtitle truncate">
                    {undone
                        ? t("agents.history.undoneRow", {
                              who,
                              when: ago(step.madeAt),
                          })
                        : t("agents.history.row", {
                              who,
                              when: ago(step.madeAt),
                          })}
                </span>
            </span>
            {step.actor.kind === "agent" && (
                <RobotIcon
                    size={16}
                    className="text-accent shrink-0"
                    aria-label={t("agents.history.agentMark")}
                />
            )}
        </>
    );
    const className = clsx(
        "rounded-4 flex w-full items-center justify-between gap-8 px-8 py-4 text-left",
        undone && "opacity-50",
    );
    // A step that changed a page goes there when selected
    if (step.pageId === null)
        return (
            <li className={className} data-testid="history-step">
                {content}
            </li>
        );
    const pageId = step.pageId;
    return (
        <li data-testid="history-step">
            <button
                type="button"
                className={clsx(
                    className,
                    "hover:bg-fg-2 cursor-pointer duration-150",
                )}
                onClick={() => selectPage({ id: pageId })}
            >
                {content}
            </button>
        </li>
    );
}

/** The show's steps since it opened, newest first: undone ones above, dimmed */
function RecentChanges() {
    const { undo, redo } = useHistorySteps();
    const rows = [
        ...[...redo].reverse().map((step) => ({ step, undone: true })),
        ...undo.map((step) => ({ step, undone: false })),
    ].slice(0, LIST_MAX);
    return (
        <div className="flex flex-col gap-4">
            <p className="text-sub text-text-subtitle font-medium">
                <T keyName="agents.history.title" />
            </p>
            {rows.length === 0 ? (
                <p className="text-body text-text-subtitle">
                    <T keyName="agents.history.empty" />
                </p>
            ) : (
                <ul
                    className="-mx-4 flex max-h-320 flex-col overflow-y-auto"
                    data-testid="history-list"
                >
                    {rows.map(({ step, undone }, index) => (
                        <StepRow
                            key={`${step.madeAt}-${index}`}
                            step={step}
                            undone={undone}
                        />
                    ))}
                </ul>
            )}
        </div>
    );
}

export default function AgentIndicator() {
    const { t } = useTranslate();
    const [working, setWorking] = useState<readonly (string | null)[]>([]);
    /** The agents seen in the last call, while the pill lingers */
    const [recent, setRecent] = useState<readonly (string | null)[]>([]);
    const [lingering, setLingering] = useState(false);
    const [open, setOpen] = useState(false);
    const steps = useHistorySteps();
    const agentSteps = hasAgentSteps(steps);
    const revertEntries = useAgentRevertStore((s) => s.entries);
    const hasActiveRevert = revertEntries.some((entry) => !entry.reverted);
    const isPlaying = useIsPlayingStore((s) => s.isPlaying);
    const playingAgent = useAgentPlaybackStore((s) => s.playingAgent);
    const agentPlaying = isPlaying && playingAgent !== null;
    const activeRequest = useAgentRequestStore((s) => s.active);
    const requestTucked = useAgentRequestStore((s) => s.tucked);
    const tuckRequest = useAgentRequestStore((s) => s.tuck);
    const requestNotice = useAgentRequestStore((s) => s.lastNotice);
    const dismissRequestNotice = useAgentRequestStore((s) => s.dismissNotice);
    const requestExpired = useAgentRequestStore((s) => s.expired);
    const dismissRequestExpired = useAgentRequestStore((s) => s.dismissExpired);
    const anchorRef = useRef<HTMLButtonElement | null>(null);
    const [floatingPos, setFloatingPos] = useState<{
        readonly left: number;
        readonly top: number;
    }>({ left: 8, top: 44 });
    const ago = useAgo();

    const showFloatingRequest =
        !open &&
        ((activeRequest !== null && !requestTucked) || requestNotice !== null);

    const updateFloatingPos = useCallback(() => {
        const rect = anchorRef.current?.getBoundingClientRect();
        if (!rect) return;
        const cardWidth = 352;
        const maxLeft = Math.max(8, window.innerWidth - cardWidth - 8);
        setFloatingPos({
            left: Math.max(8, Math.min(rect.left, maxLeft)),
            top: Math.max(8, rect.bottom + 8),
        });
    }, []);

    useEffect(() => {
        if (!showFloatingRequest) return;
        updateFloatingPos();
        window.addEventListener("resize", updateFloatingPos);
        window.addEventListener("scroll", updateFloatingPos, true);
        return () => {
            window.removeEventListener("resize", updateFloatingPos);
            window.removeEventListener("scroll", updateFloatingPos, true);
        };
    }, [showFloatingRequest, updateFloatingPos, activeRequest?.id]);

    // Escape tucks the floating request card into the pill (never declines, no cooldown) without
    // calling preventDefault or stopPropagation so Escape keeps working for the rest of the app.
    useEffect(() => {
        if (!showFloatingRequest) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            if (
                activeRequest &&
                activeRequest.status === "waiting_for_person"
            ) {
                tuckRequest();
            } else if (!activeRequest && requestNotice) {
                dismissRequestNotice();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [
        showFloatingRequest,
        activeRequest,
        requestNotice,
        tuckRequest,
        dismissRequestNotice,
    ]);

    useEffect(() => {
        const api = window.electron?.agents;
        if (!api) return;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const stop = api.onActivity((event: AgentsActivityEvent) => {
            setWorking(event.working);
            if (timer) clearTimeout(timer);
            if (event.working.length > 0) {
                setRecent(event.working);
                setLingering(true);
            } else {
                setRecent([event.client]);
                timer = setTimeout(() => setLingering(false), LINGER_MS);
            }
        });
        return () => {
            stop();
            if (timer) clearTimeout(timer);
        };
    }, []);

    // Edit ▸ Undo and Redo name the step they would take back (ADR 0022 §2)
    useEffect(() => {
        const labels: MenuHistoryLabels = {
            undo: historyActionLabel("undo", t) ?? null,
            redo: historyActionLabel("redo", t) ?? null,
        };
        window.electron?.send?.(MENU_HISTORY_CHANNEL, labels);
    }, [steps, t]);

    useActionHandler("showRecentChanges", () => setOpen(true));

    // An expired request's card goes away; the pill says so for a moment (fork #1654)
    useEffect(() => {
        if (!requestExpired) return;
        const timer = setTimeout(
            () => dismissRequestExpired(requestExpired.id),
            EXPIRED_NOTE_MS,
        );
        return () => clearTimeout(timer);
    }, [requestExpired, dismissRequestExpired]);

    const atWork = working.length > 0;
    const hasPendingRequest = activeRequest !== null;
    if (
        !atWork &&
        !agentPlaying &&
        !lingering &&
        !open &&
        !agentSteps &&
        !hasActiveRevert &&
        !hasPendingRequest &&
        !requestNotice &&
        !requestExpired
    )
        return null;
    const lastAgent = [...steps.undo, ...steps.redo].find(
        (step) => step.actor.kind === "agent",
    );
    const lastRevertAgent = revertEntries[0]?.agent;
    const names = [
        ...new Set(
            hasPendingRequest
                ? [activeRequest.agent]
                : atWork || lingering
                  ? (atWork ? working : recent).map(agentDisplayName)
                  : agentPlaying
                    ? [playingAgent]
                    : lastAgent?.actor.kind === "agent"
                      ? [lastAgent.actor.name]
                      : lastRevertAgent
                        ? [lastRevertAgent]
                        : requestNotice
                          ? [requestNotice.agent]
                          : [],
        ),
    ];
    const label = names.join(", ");
    const showExpired = !hasPendingRequest && requestExpired !== null;
    const pillLabel = hasPendingRequest
        ? t("agents.indicator.request", {
              name: shortAgentName(activeRequest.agent),
          })
        : showExpired
          ? t("agents.indicator.requestExpired", {
                name: shortAgentName(requestExpired.agent),
            })
          : agentPlaying
            ? t("agents.indicator.playing", { name: playingAgent })
            : label;
    const heading = atWork
        ? t("agents.indicator.working", { names: label })
        : agentPlaying
          ? t("agents.indicator.playingHeading", { name: playingAgent })
          : lingering
            ? t("agents.indicator.worked", { names: label })
            : null;
    const handleOpenChange = (nextOpen: boolean) => {
        setOpen(nextOpen);
        // Closing the indicator popover while a request is still pending leaves it tucked in the
        // pill rather than popping the floating card back over menus.
        if (!nextOpen && activeRequest?.status === "waiting_for_person") {
            tuckRequest();
        }
    };

    return (
        <>
            <Popover.Root open={open} onOpenChange={handleOpenChange}>
                <Popover.Trigger asChild>
                    <button
                        ref={anchorRef}
                        type="button"
                        data-testid="agent-indicator"
                        data-working={atWork || undefined}
                        data-playing={agentPlaying || undefined}
                        data-request={activeRequest?.id}
                        data-expired={showExpired || undefined}
                        data-tucked={
                            hasPendingRequest && requestTucked
                                ? "true"
                                : undefined
                        }
                        aria-label={
                            heading ??
                            (hasPendingRequest
                                ? t("agents.request.regionLabel", {
                                      agent: shortAgentName(
                                          activeRequest.agent,
                                      ),
                                  })
                                : showExpired
                                  ? pillLabel
                                  : t("agents.history.title"))
                        }
                        className={clsx(
                            "titlebar-button text-sub touch:size-44 touch:justify-center touch:px-0 text-accent hover:bg-text/10 focus-visible:ring-accent flex cursor-pointer items-center gap-6 rounded-full px-8 py-2 leading-none outline-hidden duration-150 ease-out focus-visible:ring-2",
                            (atWork || agentPlaying || hasPendingRequest) &&
                                "bg-accent/10",
                            hasPendingRequest && "ring-accent/40 ring-1",
                        )}
                    >
                        <RobotIcon
                            size={14}
                            weight={
                                atWork || agentPlaying || hasPendingRequest
                                    ? "fill"
                                    : "regular"
                            }
                        />
                        {pillLabel && (
                            <span className="touch:hidden max-w-160 truncate">
                                {pillLabel}
                            </span>
                        )}
                    </button>
                </Popover.Trigger>
                <Popover.Portal>
                    <Popover.Content
                        side="bottom"
                        align="start"
                        sideOffset={8}
                        tabIndex={-1}
                        onOpenAutoFocus={(event) => {
                            event.preventDefault();
                            (event.currentTarget as HTMLElement).focus({
                                preventScroll: true,
                            });
                        }}
                        className={clsx(
                            POPOVER_CLASS,
                            "z-50 flex w-[22rem] flex-col gap-12 outline-hidden",
                        )}
                        data-testid="agent-indicator-popover"
                    >
                        {activeRequest && (
                            <div className="border-stroke border-b pb-12">
                                <AgentRequestCardBody request={activeRequest} />
                            </div>
                        )}
                        {!activeRequest && requestNotice && (
                            <AgentRequestNoticeBanner
                                notice={requestNotice}
                                onDismiss={dismissRequestNotice}
                            />
                        )}
                        {heading && <p className="text-body">{heading}</p>}
                        <RecentChanges />
                        <AgentRevertDrawer ago={ago} />
                        <p className="text-sub text-text-subtitle">
                            <T keyName="agents.indicator.undoNote" />
                        </p>
                        <div className="flex flex-wrap justify-end gap-8">
                            <button
                                type="button"
                                className={pillButton}
                                onClick={() => {
                                    setOpen(false);
                                    openSettingsAt("experimental");
                                }}
                            >
                                <T keyName="agents.indicator.settings" />
                            </button>
                            <button
                                type="button"
                                className={pillButton}
                                onClick={() => {
                                    setOpen(false);
                                    setLingering(false);
                                    clearAgentRequests();
                                    window.electron.send(
                                        AGENTS_TURN_OFF_CHANNEL,
                                    );
                                }}
                            >
                                <T keyName="agents.indicator.turnOff" />
                            </button>
                        </div>
                    </Popover.Content>
                </Popover.Portal>
            </Popover.Root>
            {showFloatingRequest &&
                createPortal(
                    <div
                        className={clsx(
                            POPOVER_CLASS,
                            "border-accent/40 fixed z-50 flex w-[22rem] flex-col gap-12",
                        )}
                        style={{
                            left: floatingPos.left,
                            top: floatingPos.top,
                        }}
                        data-testid="agent-request-popover"
                    >
                        {activeRequest ? (
                            <AgentRequestCardBody
                                request={activeRequest}
                                onTuck={tuckRequest}
                            />
                        ) : requestNotice ? (
                            <AgentRequestNoticeBanner
                                notice={requestNotice}
                                onDismiss={dismissRequestNotice}
                            />
                        ) : null}
                    </div>,
                    document.body,
                )}
        </>
    );
}
