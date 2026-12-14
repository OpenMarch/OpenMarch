import { useEffect, type MouseEvent } from "react";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { getButtonClassName } from "@openmarch/ui";
import { RobotIcon, WarningCircleIcon, XIcon } from "@phosphor-icons/react";
import { shortAgentName } from "./agentName";
import {
    useAgentRequestStore,
    type AgentPersonRequest,
    type FailedRequestNotice,
} from "./agentRequestStore";

/**
 * Non-modal request card shown on `AgentIndicator` when a `requiresPerson` tool asks the person
 * to confirm an action (ADR 0022, 2026-12-11 amendment, decision 11).
 *
 * Security & interaction rules:
 * - Only a trusted click acts (`event.isTrusted` and `event.nativeEvent.isTrusted`).
 * - A 400 ms guard ignores clicks already under way when the card appears.
 * - Neither button is auto-focused so typing or Space in the editor never confirms by mistake.
 * - Any disabled button explains why (e.g. while an approved action is applying).
 * - The agent's name is the one text on the card the agent wrote: it is cut short and quoted as
 *   the name the agent gave itself (fork #1654).
 */

const ghostButtonClass = `${getButtonClassName({ variant: "ghost", size: "compact" })} text-body text-text-subtitle hover:text-text`;
const secondaryButtonClass = `${getButtonClassName({ variant: "secondary", size: "compact" })} text-body`;
const primaryButtonClass = `${getButtonClassName({ variant: "primary", size: "compact" })} text-body`;
const destructiveButtonClass = `${getButtonClassName({ variant: "red", size: "compact" })} text-body`;

function isTrustedClick(event: MouseEvent<HTMLButtonElement>): boolean {
    const nativeTrusted =
        event.nativeEvent !== undefined ? event.nativeEvent.isTrusted : true;
    return Boolean(event.isTrusted && nativeTrusted);
}

/**
 * Who asks, for the card's first line: "An agent calling itself “Claude Desktop” asks", or "An agent
 * asks" when the agent gave no name the app shows (`agentDisplayName`).
 */
function askedByLine(
    agent: string,
    t: ReturnType<typeof useTranslate>["t"],
): string {
    return agent === t("agents.anAgent")
        ? t("agents.request.askedByUnnamed")
        : t("agents.request.askedBySelfNamed", {
              agent: shortAgentName(agent),
          });
}

export function AgentRequestCardBody({
    request,
    onTuck,
}: {
    request: AgentPersonRequest;
    /** When provided (floating card), renders a "Later" button that tucks the card into the pill without declining. */
    onTuck?: () => void;
}) {
    const { t } = useTranslate();
    const markShown = useAgentRequestStore((s) => s.markShown);
    const markWindowFocused = useAgentRequestStore((s) => s.markWindowFocused);
    const approve = useAgentRequestStore((s) => s.approve);
    const decline = useAgentRequestStore((s) => s.decline);

    useEffect(() => {
        markShown(request.id);
        const onFocus = () => markWindowFocused();
        const onVisibility = () => {
            if (document.visibilityState === "visible") markWindowFocused();
        };
        window.addEventListener("focus", onFocus);
        document.addEventListener("visibilitychange", onVisibility);
        return () => {
            window.removeEventListener("focus", onFocus);
            document.removeEventListener("visibilitychange", onVisibility);
        };
    }, [markShown, markWindowFocused, request.id]);

    const running = request.status === "running";
    const runningReason = running
        ? t("agents.request.applyingHint")
        : undefined;

    const handleApprove = (event: MouseEvent<HTMLButtonElement>) => {
        if (!isTrustedClick(event)) return;
        void approve(request.id, { trusted: true });
    };

    const handleDecline = (event: MouseEvent<HTMLButtonElement>) => {
        if (!isTrustedClick(event)) return;
        decline(request.id, { trusted: true });
    };

    return (
        <div
            role="region"
            aria-label={t("agents.request.regionLabel", {
                agent: shortAgentName(request.agent),
            })}
            data-testid="agent-request-card"
            data-request-id={request.id}
            data-status={request.status}
            className="flex flex-col gap-10"
        >
            <div className="flex items-center gap-6">
                <RobotIcon
                    size={16}
                    weight="fill"
                    className="text-accent shrink-0"
                    aria-hidden
                />
                <span
                    className="text-sub text-text-subtitle min-w-0 font-medium break-words"
                    data-testid="agent-request-asked-by"
                >
                    {askedByLine(request.agent, t)}
                </span>
            </div>

            <div className="flex flex-col gap-4">
                <p
                    className="text-body text-text font-medium"
                    data-testid="agent-request-title"
                >
                    {t(request.titleKey, request.titleParams as never)}
                </p>
                {request.detailKey && (
                    <p
                        className="text-sub text-text-subtitle"
                        data-testid="agent-request-detail"
                    >
                        {t(request.detailKey, request.detailParams as never)}
                    </p>
                )}
                {request.detailItems && request.detailItems.length > 0 && (
                    <ul
                        className="text-sub text-text-subtitle flex max-h-[10rem] flex-col gap-2 overflow-y-auto"
                        data-testid="agent-request-items"
                    >
                        {request.detailItems.map((item, index) => (
                            <li
                                key={`${index}-${item}`}
                                className="truncate"
                                title={item}
                            >
                                {item}
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {running && (
                <p
                    className="text-sub text-text-subtitle"
                    role="status"
                    data-testid="agent-request-running"
                >
                    <T keyName="agents.request.applyingHint" />
                </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-8">
                {onTuck ? (
                    <button
                        type="button"
                        data-testid="agent-request-later"
                        disabled={running}
                        title={runningReason}
                        className={clsx(
                            ghostButtonClass,
                            running && "cursor-not-allowed opacity-50",
                        )}
                        onClick={onTuck}
                    >
                        <T keyName="agents.request.later" />
                    </button>
                ) : (
                    <span />
                )}
                <div className="flex flex-wrap items-center justify-end gap-8">
                    <button
                        type="button"
                        data-testid="agent-request-decline"
                        disabled={running}
                        title={runningReason}
                        className={clsx(
                            secondaryButtonClass,
                            running && "cursor-not-allowed opacity-50",
                        )}
                        onClick={handleDecline}
                    >
                        <T keyName="agents.request.decline" />
                    </button>
                    <button
                        type="button"
                        data-testid="agent-request-approve"
                        disabled={running}
                        title={runningReason}
                        className={clsx(
                            request.destructive
                                ? destructiveButtonClass
                                : primaryButtonClass,
                            running && "cursor-not-allowed opacity-50",
                        )}
                        onClick={handleApprove}
                    >
                        {running ? (
                            <T keyName="agents.request.applying" />
                        ) : (
                            t(
                                request.confirmLabelKey,
                                request.confirmLabelParams as never,
                            )
                        )}
                    </button>
                </div>
            </div>
        </div>
    );
}

export function AgentRequestNoticeBanner({
    notice,
    onDismiss,
}: {
    notice: FailedRequestNotice;
    onDismiss: () => void;
}) {
    const { t } = useTranslate();
    return (
        <div
            role="alert"
            data-testid="agent-request-error"
            className="bg-red/10 border-red/30 rounded-6 text-sub flex items-start justify-between gap-8 border p-8"
        >
            <div className="flex min-w-0 items-start gap-6">
                <WarningCircleIcon
                    size={16}
                    className="text-red mt-2 shrink-0"
                    aria-hidden
                />
                <span className="text-text min-w-0">
                    {t("agents.request.blockedNotice", {
                        agent: shortAgentName(notice.agent),
                        reason: notice.message,
                    })}
                </span>
            </div>
            <button
                type="button"
                aria-label={t("agents.request.dismissNotice")}
                data-testid="agent-request-error-dismiss"
                className="text-text-subtitle hover:text-text shrink-0 cursor-pointer duration-150"
                onClick={onDismiss}
            >
                <XIcon size={16} aria-hidden />
            </button>
        </div>
    );
}
