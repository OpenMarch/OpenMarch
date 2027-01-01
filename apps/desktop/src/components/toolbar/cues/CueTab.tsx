/**
 * A cue tab in the toolbar: Position, Posture, Facing, Equipment or Visible. One row that shows
 * exactly one of three things (docs/timeline/ui.md, UI-41), so the line is never two jobs at
 * once:
 *
 * - **Nobody selected, no cue picked** (`start`): the Add button and one sentence that says how
 *   to start. Add opens the add menu (`CueAddMenu`) on the playhead's count for everyone.
 * - **Performers selected, no cue picked** (`selection`): who and where ("Color Guard 16 · Page
 *   3, count 15"), then a chip for each thing they can do there, then "More…", which opens the
 *   add menu for them (key A). A chip sets its value at the playhead for the selection
 *   (`CueCommands.choose`); the ones that don't fit the row are in More's menu. What they do
 *   now is in the accent color, and each chip whose value the lanes draw in a color starts with
 *   a dot of that color, so the row is the lanes' legend. Position lists only what fits who it
 *   is about on this count (UI-36): one group's values as chips, or a chip with a menu per
 *   group. Pointing at a chip previews it on the field.
 * - **A cue picked** (`cue`): only its own line (`CueSettings`), which takes the whole row.
 *
 * The chips no longer count who has what (UI-35's numbers went with UI-41): a row's name in the
 * lanes selects its people.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CaretDownIcon, PlusIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { cueLibraryValue, type PerformerCarry } from "@openmarch/core";
import { FlagPicture } from "@/components/assets/FlagPicture";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useIsTouchMode } from "@/stores/InputModeStore";
import {
    isLibraryChoice,
    type CueChoice,
    type CueKind,
} from "@/cues/cueChoice";
import { useCuePreviewStore } from "@/cues/cuePreview";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { performersOnly, takersOf } from "@/cues/doesNow";
import { carriesAt } from "@/cues/libraryCues";
import type { LaneTone } from "@/cues/kindRows";
import { useCueCommands, type CueCommands } from "@/cues/useCueCommands";
import { useToolbarTabStore } from "@/stores/ToolbarTabStore";
import { useWhoNamer } from "@/cues/useWhoNamer";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import ActionButton from "@/shortcuts/ActionButton";
import { runAction } from "@/shortcuts/registry";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { cueCountsWhere } from "@/cues/countsWhere";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { LegendDot } from "./ChipParts";
import ChipRow, { CHIP_CLASS, type ChipRowItem } from "./ChipRow";
import CueChip from "./CueChip";
import CueSettings from "./CueSettings";
import CueAddMenu from "./CueAddMenu";
import { toneOf } from "./cueOptionTone";
import {
    useCueWords,
    type CueOption,
    type EquipmentFamilyOptions,
} from "./useCueWords";

/** Why nothing can be chosen now, or undefined */
function useChooseReason(
    kind: CueKind,
    commands: CueCommands,
): string | undefined {
    const { t } = useTranslate();
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    if (isPlaying) return t(PAUSED[kind]);
    if (commands.canChoose(kind)) return undefined;
    return commands.count === null
        ? t("cues.reason.noCount")
        : t("toolbar.cues.pickWho");
}

/** Why each kind can't be chosen while the show plays */
const PAUSED = {
    position: "cues.reason.pausedPosition",
    posture: "cues.reason.pausedPosture",
    facing: "cues.reason.pausedFacing",
    equipment: "cues.reason.paused",
    visible: "cues.reason.pausedVisible",
} as const satisfies Record<CueKind, string>;

/**
 * Who the chips are for and where: "Color Guard 16 · Page 3, count 15". The row's own name when
 * the selection is exactly a row's people (`useWhoNamer`). Null with nobody to name.
 */
function useWhoWhere(
    kind: CueKind,
    commands: CueCommands,
    /** The chip pointed at: a Position value is written only for who it fits (UI-36) */
    choice: CueChoice | null,
): string | null {
    const { t } = useTranslate();
    const namer = useWhoNamer();
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const reached =
        choice?.kind === kind && isLibraryChoice(choice)
            ? commands.reaches(choice)
            : [];
    const ids =
        reached.length > 0
            ? reached
            : performersOnly(kind)
              ? commands.selectedIds
              : commands.facingIds;
    if (ids.length === 0) return null;
    const { name, count, counted } = namer(ids);
    const who = counted ? name : t("cues.who.named", { name, count });
    const beat = beats?.findIndex((b) => b.id === commands.beatId) ?? -1;
    // Where a chip would write: a turn lands on the playhead's count, and any other cue starts
    // on the count after it, as its own line then says (`cueCountsWhere`, UI-43)
    const where =
        beat < 0
            ? null
            : kind === "facing"
              ? beatWhere(beat, pageBoxes)
              : cueCountsWhere(beat, beat + 1, pageBoxes);
    return where
        ? t("toolbar.cues.whoWhere", {
              who,
              where: translateTimelineText(where),
          })
        : who;
}

/**
 * The button that opens the add menu on the playhead's count, by running the `cueAdd` action as
 * its key and the palette do: "Add" with nobody selected, when the menu is for everyone, and
 * "More…" after the chips with performers selected, when it is for them.
 */
function AddButton({
    wrap,
    more,
}: {
    wrap: React.RefObject<HTMLSpanElement | null>;
    /** After the chips: everything else the selected can do */
    more: boolean;
}) {
    const { t } = useTranslate();
    return (
        <span ref={wrap} className="flex shrink-0">
            <ActionButton
                action="cueAdd"
                hint={t(
                    more
                        ? "toolbar.cues.addHint"
                        : "toolbar.cues.addHintEveryone",
                )}
                // Under the button: above it are the toolbar's tabs, which it must not cover
                tipSide="bottom"
                data-testid="cue-add-button"
                data-more={more || undefined}
                className={clsx(
                    CHIP_CLASS,
                    "border-stroke bg-fg-2 touch:h-44 touch:px-14 enabled:hover:bg-text/10 border",
                )}
            >
                {more ? (
                    t("toolbar.cues.moreAdd")
                ) : (
                    <>
                        <PlusIcon size={14} />
                        {t("toolbar.cues.add")}
                    </>
                )}
            </ActionButton>
        </span>
    );
}

/** A family's color when all it holds are drawn in one (the horns, the drums), or null */
function familyTone(family: EquipmentFamilyOptions): LaneTone | null {
    const tones = new Set(family.options.map(toneOf));
    return tones.size === 1 ? [...tones][0]! : null;
}

export default function CueTab({ kind }: { kind: CueKind }) {
    const { t } = useTranslate();
    const commands = useCueCommands();
    const touch = useIsTouchMode();
    const pickedId = useCueSelectionStore((s) => s.cueId);
    // Which of its three things the row shows (UI-41)
    const state =
        commands.cue !== null &&
        commands.cue.id === pickedId &&
        commands.cue.type === kind
            ? "cue"
            : (performersOnly(kind) ? commands.selectedIds : commands.facingIds)
                    .length > 0
              ? "selection"
              : "start";
    const reason = useChooseReason(kind, commands);
    const words = useCueWords(commands.show?.flags);
    // Position (UI-36): what the people a chip would reach hold on the playhead's count. They
    // are the selected, or with nobody selected everyone
    const held = useMemo((): ReadonlySet<PerformerCarry> | null => {
        const { show, count } = commands;
        if (!show || count === null) return null;
        return carriesAt(
            show.compiled,
            commands.selectedIds.length > 0
                ? commands.selectedIds
                : takersOf("position", show),
            count,
        );
    }, [commands]);
    // The groups with something for them: the others aren't listed
    const positionGroups = useMemo(
        () =>
            words.pose.position.filter(
                (group) =>
                    held === null || held.has(group.family as PerformerCarry),
            ),
        [words, held],
    );
    // What's pointed at shows on the field
    const [pointed, setPointed] = useState<CueChoice | null>(null);
    const choice = pointed;
    // The chips go when a cue is picked (UI-41), and a chip that goes while the pointer is on
    // it never says the pointer left: what it previewed would stay on the field
    useEffect(() => {
        if (state !== "selection") setPointed(null);
    }, [state]);
    const blocked = reason !== undefined;
    const whoWhere = useWhoWhere(kind, commands, choice);
    const edit = useMemo(
        () => (choice && !blocked ? commands.planChoice(choice) : null),
        [choice, blocked, commands],
    );
    // Where the add menu opens when no counts were marked on a row: under its button, or with
    // a cue picked (when the row is that cue's line) under the row
    const row = useRef<HTMLDivElement>(null);
    const addWrap = useRef<HTMLSpanElement>(null);
    const addButton = useMemo(
        () => ({
            get current() {
                return addWrap.current?.querySelector("button") ?? row.current;
            },
        }),
        [],
    );
    // The field's menu opened this tab to add something: the add menu opens, ready to type
    // in, once the tab's commands are in place. Where it can't (the show plays), the button
    // takes the keyboard and says why
    const addNext = useToolbarTabStore((s) => s.addNext);
    useEffect(() => {
        if (!addNext) return;
        useToolbarTabStore.getState().setAddNext(false);
        // (Not canceled on cleanup: clearing the flag above runs this effect again)
        requestAnimationFrame(() => {
            if (!runAction("cueAdd"))
                addWrap.current?.querySelector("button")?.focus();
        });
    }, [addNext]);
    const preview = useCuePreviewStore((s) => s.preview);
    useEffect(() => preview(edit), [preview, edit]);
    useEffect(() => () => preview(null), [preview]);

    // Their own instrument is lit only when no chip names it (they hold different ones)
    const named = [
        ...words.showFlags,
        words.nothing,
        ...words.families.flatMap((f) => f.options),
    ].some((o) => commands.chosen(o.choice));
    const isOn = (option: CueOption) =>
        commands.chosen(option.choice) && !(option === words.usual && named);

    const dot = (option: CueOption) => {
        const tone = toneOf(option);
        return (
            tone && <LegendDot tone={tone} testId={`cue-dot-${option.key}`} />
        );
    };

    /** Why this one choice can't be made though others can: a Position value that fits nobody */
    const fitReason = (option: CueOption) =>
        option.choice.kind === "position" &&
        commands.reaches(option.choice).length === 0
            ? t("cues.reason.fitsNobody")
            : undefined;
    const chip = (option: CueOption) => {
        return (
            <CueChip
                key={option.key}
                testId={`cue-chip-${option.key}`}
                on={isOn(option)}
                disabledReason={reason ?? fitReason(option)}
                onPreview={(on) => setPointed(on ? option.choice : null)}
                onChoose={() => commands.choose(option.choice)}
                lead={dot(option)}
            >
                {option.flag && (
                    <FlagPicture
                        hash={option.flag.thumbnail}
                        className="size-16"
                    />
                )}
                {option.label}
            </CueChip>
        );
    };

    const itemOf = (option: CueOption): ChipRowItem => ({
        key: option.key,
        label: (
            <>
                {toneOf(option) && <span className="size-8" />}
                {option.flag && <span className="size-16" />}
                {option.label}
            </>
        ),
        chip: chip(option),
    });
    const familyItem = (family: EquipmentFamilyOptions): ChipRowItem => {
        const held =
            family.options.find((o) => commands.chosen(o.choice))?.label ??
            null;
        const tone = familyTone(family);
        return {
            key: family.family,
            label: (
                <>
                    {tone && <span className="size-8" />}
                    {held ?? family.label}
                    <span className="w-12" />
                </>
            ),
            chip: (
                <FamilyChip
                    family={family}
                    held={held}
                    tone={tone}
                    reason={reason}
                    onClosed={() => setPointed(null)}
                    chip={chip}
                />
            ),
        };
    };
    const angle: ChipRowItem = {
        key: "angle",
        label: t("cues.facing.angle"),
        chip: (
            <ActionButton
                action="facingAngle"
                className="text-body h-26 shrink-0 rounded-full px-10 whitespace-nowrap"
            >
                {t("cues.facing.angle")}
            </ActionButton>
        ),
    };
    const items: Record<CueKind, () => readonly ChipRowItem[]> = {
        // One group's values as chips; several groups as a chip with a menu each (UI-36)
        position: () =>
            positionGroups.length === 1
                ? positionGroups[0]!.options.map(itemOf)
                : positionGroups.map(familyItem),
        posture: () =>
            words.pose.posture.flatMap((group) => group.options.map(itemOf)),
        equipment: () => [
            // The guard's own equipment changes the most: it folds away last
            ...[
                words.usual,
                words.nothing,
                ...(words.families[0]?.options ?? []),
                ...words.showFlags,
            ].map(itemOf),
            ...words.families.slice(1).map(familyItem),
        ],
        facing: () => [...words.facing.map(itemOf), angle],
        visible: () => words.visible.map(itemOf),
    };

    // Position with nothing to offer: who it is about holds nothing there (UI-36)
    const nobodyFits =
        kind === "position" && held !== null && positionGroups.length === 0
            ? t(
                  commands.selectedIds.length > 0
                      ? "toolbar.cues.noPositionSelected"
                      : "toolbar.cues.noPositionAnyone",
              )
            : null;
    // A value that shows only on holds (a kneel), while it is what they do, or what is pointed
    // at: the line says so, since on the counts where they travel nothing shows
    const holdsOnly = [
        ...(choice ? [choice] : []),
        ...words.pose.posture.flatMap((group) =>
            group.options.map((o) => o.choice),
        ),
    ].some(
        (c, i) =>
            c.kind === kind &&
            isLibraryChoice(c) &&
            cueLibraryValue(c.value)?.standingOnly === true &&
            // The first is the one pointed at; the rest count while in effect
            ((choice !== null && i === 0) || commands.chosen(c)),
    )
        ? t("toolbar.cues.holdsOnly")
        : null;

    // One row that never wraps: a second one would move the field under it
    return (
        <div
            ref={row}
            className="flex w-full min-w-0 items-center gap-8"
            data-testid={`cue-tab-${kind}`}
            data-state={state}
        >
            <CueAddMenu
                kind={kind}
                commands={commands}
                words={words}
                button={addButton}
            />
            {state === "cue" ? (
                // The picked cue's own line, and nothing else
                <CueSettings kind={kind} commands={commands} words={words} />
            ) : state === "start" ? (
                <>
                    <AddButton wrap={addWrap} more={false} />
                    {/* How to start: by marking counts on a row, or by saying who first */}
                    <span
                        data-testid="cue-start-hint"
                        className="text-sub text-text-subtitle min-w-0 flex-1 truncate"
                        title={t(START_HINT[touch ? "touch" : "mouse"])}
                    >
                        {t(START_HINT[touch ? "touch" : "mouse"])}
                    </span>
                </>
            ) : (
                <>
                    {whoWhere && (
                        <span
                            data-testid="cue-who"
                            title={whoWhere}
                            className="text-body touch:basis-full max-w-[40%] shrink-0 truncate font-medium"
                        >
                            {whoWhere}
                        </span>
                    )}
                    {nobodyFits ? (
                        // Nothing to list: nobody it is about holds anything with a position
                        // here
                        <span
                            data-testid="cue-no-fit"
                            className="text-sub text-text-subtitle min-w-0 flex-1 truncate"
                            title={nobodyFits}
                        >
                            {nobodyFits}
                        </span>
                    ) : (
                        <ChipRow items={items[kind]()} />
                    )}
                    <AddButton wrap={addWrap} more />
                    {holdsOnly && (
                        <span className="touch:basis-full @container min-w-0 flex-1 basis-0">
                            <span
                                data-testid="cue-hint"
                                title={holdsOnly}
                                className="text-sub text-text-subtitle block truncate @max-[120px]:hidden"
                            >
                                {holdsOnly}
                            </span>
                        </span>
                    )}
                </>
            )}
        </div>
    );
}

/** How to start, as a mouse does it and as a finger does */
const START_HINT = {
    mouse: "toolbar.cues.startHint",
    touch: "toolbar.cues.startHintTouch",
} as const;

/**
 * A family of instruments, folded into one chip; it names the one everyone holds. Its dot is the
 * family's color in the lanes.
 */
function FamilyChip({
    family,
    held,
    tone,
    reason,
    onClosed,
    chip,
}: {
    family: EquipmentFamilyOptions;
    held: string | null;
    tone: LaneTone | null;
    reason: string | undefined;
    onClosed: () => void;
    chip: (option: CueOption) => React.ReactNode;
}) {
    const [open, setOpen] = useState(false);
    return (
        <Popover.Root
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) onClosed();
            }}
        >
            <Popover.Trigger
                disabled={reason !== undefined}
                data-testid={`cue-family-${family.family}`}
                className={clsx(
                    CHIP_CLASS,
                    // Greyed out, the dot keeps its color: it is the lanes' legend either way
                    held
                        ? "bg-accent/15 text-accent disabled:bg-accent/8"
                        : "enabled:hover:bg-text/10",
                )}
            >
                {tone && (
                    <LegendDot
                        tone={tone}
                        testId={`cue-dot-${family.family}`}
                    />
                )}
                <span
                    className={clsx(
                        "flex items-center gap-6",
                        reason !== undefined && "opacity-50",
                    )}
                >
                    {held ?? family.label}
                    <CaretDownIcon size={12} />
                </span>
            </Popover.Trigger>
            <Popover.Portal>
                <Popover.Content
                    sideOffset={8}
                    align="start"
                    collisionPadding={8}
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex max-w-320 flex-wrap gap-2 p-6",
                    )}
                    onClick={() => {
                        // Closed here, not by Radix: the field's preview of what was pointed at
                        // ends with it, as when it closes any other way
                        setOpen(false);
                        onClosed();
                    }}
                >
                    {family.options.map(chip)}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
