import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useTranslate } from "@tolgee/react";
import {
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerButton,
} from "@openmarch/ui";
import { MinusIcon, PlusIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueKind } from "@/cues/cueChoice";
import { transitionForTurn, turnCounts } from "@/cues/cueEdges";
import { describePerformers } from "@/cues/cueLabel";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import type { CueCommands } from "@/cues/useCueCommands";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import ActionButton from "@/shortcuts/ActionButton";
import {
    isActionEnabled,
    subscribeToActionHandlers,
} from "@/shortcuts/registry";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import ToolbarSection from "../ToolbarSection";
import { CUE_WHO_ACTIONS } from "./useCueWords";

/**
 * The picked cue's settings, at the end of its cue tab: who and where it is, how long it takes or
 * lasts, and delete. Outlined in the accent color while the tab's choices change it; when they'd add
 * a new cue instead (someone else is selected, or the playhead moved on) it isn't, and it offers to
 * add or remove the selection.
 */
export default function CueSettings({
    kind,
    commands,
}: {
    kind: CueKind;
    commands: CueCommands;
}) {
    const { t } = useTranslate();
    const pickedId = useCueSelectionStore((s) => s.cueId);
    const pick = useCueSelectionStore((s) => s.pick);
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const cue = commands.cue;
    const who = useMemo(
        () =>
            cue && commands.show
                ? // Not the cue's stored label, which can say what they held before it ("Flags",
                  // on a cue that hands them rifles)
                  describePerformers({
                      ids: cue.marcherIds,
                      marchers: commands.show.marchers,
                      words: {
                          performers: (count) =>
                              t("cues.label.performers", { count }),
                      },
                  })
                : "",
        [cue, commands.show, t],
    );
    if (!cue || pickedId !== cue.id || cue.type !== kind) return null;
    const editing = commands.editing?.id === cue.id;
    // The who button names them already while they're the ones selected
    const theirs =
        commands.facingIds.length === cue.marcherIds.length &&
        commands.facingIds.every((id) => cue.marcherIds.includes(id));
    const where = beatWhere(
        beats?.findIndex((b) => b.id === cue.beatId) ?? 0,
        pageBoxes,
    );
    return (
        <ToolbarSection
            aria-label={t("toolbar.cues.settingsLabel")}
            data-testid="cue-settings"
            data-editing={editing || undefined}
            className={clsx(
                "shrink-0 gap-12 px-12",
                editing && "border-accent",
            )}
        >
            <span className="text-body flex items-baseline gap-6 whitespace-nowrap">
                {!theirs && (
                    <span className="max-w-144 truncate @max-[1100px]:max-w-80">
                        {who}
                    </span>
                )}
                <span
                    className={clsx(
                        "text-sub",
                        editing ? "text-accent" : "text-text-subtitle",
                    )}
                >
                    {where
                        ? translateTimelineText(where)
                        : t("timeline.readout.home")}
                </span>
            </span>
            {kind === "facing" && <TurnCounts cue={cue} commands={commands} />}
            {kind === "equipment" && <Lasts cue={cue} commands={commands} />}
            {/* With all of them selected, removing them is what delete does */}
            {CUE_WHO_ACTIONS.filter(
                (action) => action === "cueAddSelected" || !theirs,
            ).map((action) => (
                <WhenEnabled key={action} action={action}>
                    <ActionButton
                        action={action}
                        className="text-body whitespace-nowrap"
                    >
                        {t(
                            action === "cueAddSelected"
                                ? "toolbar.cues.addSelected"
                                : "toolbar.cues.removeSelected",
                        )}
                    </ActionButton>
                </WhenEnabled>
            ))}
            <ActionButton action="cueDelete" data-testid="cue-settings-delete">
                <TrashIcon size={16} />
            </ActionButton>
            <Tip label={t("toolbar.cues.done")}>
                <button
                    type="button"
                    aria-label={t("toolbar.cues.done")}
                    className="hover:text-accent focus-visible:text-accent outline-hidden"
                    onClick={() => pick(null)}
                >
                    <XIcon size={16} />
                </button>
            </Tip>
        </ToolbarSection>
    );
}

function WhenEnabled({
    action,
    children,
}: {
    action: (typeof CUE_WHO_ACTIONS)[number];
    children: React.ReactNode;
}) {
    const enabled = useSyncExternalStore(subscribeToActionHandlers, () =>
        isActionEnabled(action),
    );
    return enabled ? children : null;
}

const STEP_CLASS =
    "hover:bg-text/10 focus-visible:ring-accent flex size-22 items-center justify-center rounded-full outline-hidden focus-visible:ring-2 disabled:opacity-50";

/** How many counts the turn takes: 0 is instant. It ends on the cue's count. */
function TurnCounts({
    cue,
    commands,
}: {
    cue: DatabaseCue;
    commands: CueCommands;
}) {
    const { t } = useTranslate();
    const counts = turnCounts(cue.transition);
    const [text, setText] = useState(String(counts));
    useEffect(() => setText(String(counts)), [counts, cue.id]);
    const set = (next: number) => {
        if (!Number.isFinite(next) || next < 0) {
            setText(String(counts));
            return;
        }
        commands.editTurn({ transition: transitionForTurn(Math.round(next)) });
    };
    return (
        <span className="text-body flex items-center gap-4 whitespace-nowrap">
            {t("toolbar.cues.turnOver")}
            <button
                type="button"
                aria-label={t("toolbar.cues.turnFewer")}
                disabled={counts === 0}
                className={STEP_CLASS}
                onClick={() => set(counts - 1)}
            >
                <MinusIcon size={12} />
            </button>
            <input
                data-testid="cue-settings-turn"
                aria-label={t("toolbar.cues.turnLabel")}
                inputMode="numeric"
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => {
                    if (text !== String(counts)) set(Number(text || 0));
                }}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="rounded-6 border-stroke bg-fg-2 text-body focus:border-accent h-26 w-32 border text-center outline-hidden"
            />
            <button
                type="button"
                aria-label={t("toolbar.cues.turnMore")}
                className={STEP_CLASS}
                onClick={() => set(counts + 1)}
            >
                <PlusIcon size={12} />
            </button>
            {t("toolbar.cues.turnCounts", { count: counts })}
        </span>
    );
}

const LENGTHS = [1, 2, 4, 8, 16] as const;
const LASTING = "lasting";

/** How long equipment lasts: until their next change, or some counts */
function Lasts({ cue, commands }: { cue: DatabaseCue; commands: CueCommands }) {
    const { t } = useTranslate();
    const lengths = [
        ...new Set([...LENGTHS, ...(cue.length === null ? [] : [cue.length])]),
    ].sort((a, b) => a - b);
    const nameOf = (length: number | null) =>
        length === null
            ? t("toolbar.cues.untilNext")
            : t("cues.lane.forCounts", { count: length });
    return (
        <Select
            value={cue.length === null ? LASTING : String(cue.length)}
            onValueChange={(value) =>
                commands.setLength(value === LASTING ? null : Number(value))
            }
        >
            <SelectTriggerButton
                label={nameOf(cue.length)}
                data-testid="cue-settings-lasts"
                aria-label={t("toolbar.cues.lastsLabel")}
                className="h-26 px-10"
            />
            <SelectContent>
                <SelectItem value={LASTING}>{nameOf(null)}</SelectItem>
                {lengths.map((length) => (
                    <SelectItem key={length} value={String(length)}>
                        {nameOf(length)}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
