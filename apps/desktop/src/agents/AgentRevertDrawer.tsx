import { useState } from "react";
import clsx from "clsx";
import { T, useTranslate } from "@tolgee/react";
import { getButtonClassName } from "@openmarch/ui";
import {
    ArrowCounterClockwiseIcon,
    CaretDownIcon,
    CaretRightIcon,
    RobotIcon,
} from "@phosphor-icons/react";
import {
    useAgentRevertStore,
    type AgentRevertEntry,
    type RevertDisplayValue,
} from "./agentRevertStore";

/**
 * Revert drawer inside `AgentIndicator`'s popover: lists changes an agent made that do not create
 * an undo step (app and view settings now; playback, view and selection next), newest first, each
 * with a one-click Revert button.
 */

const revertButtonClass = `${getButtonClassName({ variant: "secondary", size: "compact" })} text-body shrink-0`;

function formatRevertValue(
    value: RevertDisplayValue,
    t: ReturnType<typeof useTranslate>["t"],
): string {
    if (value === true) return t("agents.revert.valueOn");
    if (value === false) return t("agents.revert.valueOff");
    if (value === null) return t("agents.revert.valueNone");
    return String(value);
}

function RevertRow({
    entry,
    ago,
    reverting,
    onRevert,
}: {
    entry: AgentRevertEntry;
    ago: (madeAt: number) => string;
    reverting: boolean;
    onRevert: (id: string) => void;
}) {
    const { t } = useTranslate();
    const label = t(entry.labelKey, entry.labelParams as never);
    const subtitle = entry.reverted
        ? t("agents.revert.revertedRow", {
              who: entry.agent,
              when: ago(entry.madeAt),
          })
        : entry.fromValue !== undefined && entry.toValue !== undefined
          ? t("agents.revert.changeRow", {
                from: formatRevertValue(entry.fromValue, t),
                to: formatRevertValue(entry.toValue, t),
                who: entry.agent,
                when: ago(entry.madeAt),
            })
          : t("agents.history.row", {
                who: entry.agent,
                when: ago(entry.madeAt),
            });

    return (
        <li
            data-testid="agent-revert-row"
            data-reverted={entry.reverted || undefined}
            className={clsx(
                "rounded-4 flex w-full items-center justify-between gap-8 px-8 py-4 text-left",
                entry.reverted && "opacity-50",
            )}
        >
            <span className="flex min-w-0 flex-col">
                <span className="text-body truncate">{label}</span>
                <span className="text-sub text-text-subtitle truncate">
                    {subtitle}
                </span>
                {!entry.reverted && entry.lastError && (
                    <span
                        className="text-sub text-red"
                        role="alert"
                        data-testid="agent-revert-error"
                    >
                        {entry.lastError}
                    </span>
                )}
            </span>
            {entry.reverted ? (
                <RobotIcon
                    size={16}
                    className="text-accent shrink-0"
                    aria-label={t("agents.history.agentMark")}
                />
            ) : (
                <button
                    type="button"
                    data-testid="agent-revert-button"
                    disabled={reverting}
                    className={revertButtonClass}
                    onClick={() => onRevert(entry.id)}
                >
                    <ArrowCounterClockwiseIcon size={16} aria-hidden />
                    <T keyName="agents.revert.action" />
                </button>
            )}
        </li>
    );
}

export default function AgentRevertDrawer({
    ago,
}: {
    ago: (madeAt: number) => string;
}) {
    const { t } = useTranslate();
    const entries = useAgentRevertStore((s) => s.entries);
    const revertingIds = useAgentRevertStore((s) => s.revertingIds);
    const revertEntry = useAgentRevertStore((s) => s.revertEntry);
    const revertAll = useAgentRevertStore((s) => s.revertAll);
    const [drawerOpen, setDrawerOpen] = useState(true);

    if (entries.length === 0) return null;

    const activeCount = entries.filter((item) => !item.reverted).length;
    const anyReverting = revertingIds.length > 0;

    return (
        <div
            className="border-stroke flex flex-col gap-4 border-t pt-8"
            data-testid="agent-revert-drawer"
        >
            <div className="flex items-center justify-between gap-8">
                <button
                    type="button"
                    data-testid="agent-revert-toggle"
                    aria-expanded={drawerOpen}
                    className="text-sub text-text-subtitle hover:text-text flex cursor-pointer items-center gap-4 font-medium duration-150"
                    onClick={() => setDrawerOpen((current) => !current)}
                >
                    {drawerOpen ? (
                        <CaretDownIcon size={16} aria-hidden />
                    ) : (
                        <CaretRightIcon size={16} aria-hidden />
                    )}
                    <span>
                        {activeCount > 0
                            ? t("agents.revert.titleWithCount", {
                                  count: activeCount,
                              })
                            : t("agents.revert.title")}
                    </span>
                </button>
                {activeCount > 1 && (
                    <button
                        type="button"
                        data-testid="agent-revert-all"
                        disabled={anyReverting}
                        className={revertButtonClass}
                        onClick={() => void revertAll()}
                    >
                        <T keyName="agents.revert.revertAll" />
                    </button>
                )}
            </div>
            {drawerOpen && (
                <ul
                    className="-mx-4 flex max-h-200 flex-col overflow-y-auto"
                    data-testid="agent-revert-list"
                >
                    {entries.map((entry) => (
                        <RevertRow
                            key={entry.id}
                            entry={entry}
                            ago={ago}
                            reverting={revertingIds.includes(entry.id)}
                            onRevert={(id) => void revertEntry(id)}
                        />
                    ))}
                </ul>
            )}
        </div>
    );
}
