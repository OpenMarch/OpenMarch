/**
 * A cue tab in the toolbar: Position, Posture, Facing, Equipment or Visible. One row, the same
 * for every kind: the Add button, then what the selection can do as chips (what they do now is
 * in the accent color), then the settings of the picked cue. Position lists only what fits who
 * it is about on this count (UI-36): one group's values as chips, or a chip with a menu per
 * group. Pointing at a chip previews it on the field.
 *
 * Everything in the row before the settings adds a cue (docs/timeline/ui.md, UI-40):
 *
 * - **Add** opens the add menu (`CueAddMenu`) on the playhead's count for the selection, as
 *   marking counts on a lane's row opens it there. Its box takes a name with counts ("toss 6x",
 *   "down 4"), and its key is A.
 * - **A chip** sets its value at the playhead for the selection (`CueCommands.choose`), and a
 *   quiet line after the chips says who and where: "Adds to Trumpet 24 at Page 4 count 3".
 *
 * The picked cue is changed from its own settings line at the row's end (`CueSettings`), never
 * by a chip.
 *
 * The chips also answer "who has what on this count" (UI-35). Each one whose value the lanes draw
 * in a color starts with a dot of that color, so the row is the lanes' legend. While the people
 * the tab is about (the selected, or everyone) are split between values, each chip someone has
 * ends with how many, and that number is a button that selects them (`ChipParts.tsx`).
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
import {
    isLibraryChoice,
    type CueChoice,
    type CueKind,
} from "@/cues/cueChoice";
import { useCuePreviewStore } from "@/cues/cuePreview";
import { hasNow, performersOnly, takersOf } from "@/cues/doesNow";
import { carriesAt } from "@/cues/libraryCues";
import type { LaneTone } from "@/cues/kindRows";
import { choiceKey, idsWith } from "@/cues/whoHasWhat";
import { useCueCommands, type CueCommands } from "@/cues/useCueCommands";
import { useToolbarTabStore } from "@/stores/ToolbarTabStore";
import { useWhoNamer } from "@/cues/useWhoNamer";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import ActionButton from "@/shortcuts/ActionButton";
import { runAction } from "@/shortcuts/registry";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import {
    ChipCount,
    CountRuler,
    LegendDot,
    SPLIT_MAIN_CLASS,
    SPLIT_SHELL_CLASS,
    type ChipCountProps,
} from "./ChipParts";
import ChipRow, { CHIP_CLASS, type ChipRowItem } from "./ChipRow";
import CueChip from "./CueChip";
import CueSettings from "./CueSettings";
import CueAddMenu from "./CueAddMenu";
import CueValueSettings from "./CueValueSettings";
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
 * What a chip will do: who its cue is for and where ("Adds to Trumpet 24 at Page 4 count 3").
 * Null while nothing can be chosen (the chips say why).
 */
function useAddsTo(
    kind: CueKind,
    commands: CueCommands,
    blocked: boolean,
    /** The chip pointed at: a Position value is written only for who it fits (UI-36) */
    choice: CueChoice | null,
): string | null {
    const { t } = useTranslate();
    const namer = useWhoNamer();
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    if (blocked) return null;
    const ids =
        choice?.kind === kind && isLibraryChoice(choice)
            ? commands.reaches(choice)
            : performersOnly(kind)
              ? commands.selectedIds
              : commands.facingIds;
    if (ids.length === 0) return null;
    const { name, count, counted } = namer(ids);
    const who = counted ? name : t("cues.who.named", { name, count });
    const beat = beats?.findIndex((b) => b.id === commands.beatId) ?? -1;
    const where = beat < 0 ? null : beatWhere(beat, pageBoxes);
    return where
        ? t("toolbar.cues.addsTo", { who, where: translateTimelineText(where) })
        : t("toolbar.cues.addsToNoWhere", { who });
}

/**
 * The Add button (UI-40), first in every cue tab: it opens the add menu on the playhead's count
 * for the selection, by running the `cueAdd` action as its key and the palette do.
 */
function AddButton({
    wrap,
}: {
    wrap: React.RefObject<HTMLSpanElement | null>;
}) {
    const { t } = useTranslate();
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
                wrap.current?.querySelector("button")?.focus();
        });
    }, [addNext, wrap]);
    return (
        <span ref={wrap} className="flex shrink-0">
            <ActionButton
                action="cueAdd"
                hint={t("toolbar.cues.addHint")}
                data-testid="cue-add-button"
                className={clsx(
                    CHIP_CLASS,
                    "border-stroke bg-fg-2 touch:h-44 touch:px-14 enabled:hover:bg-text/10 border",
                )}
            >
                <PlusIcon size={14} />
                {t("toolbar.cues.add")}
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
    const playing = useIsPlaying()?.isPlaying ?? false;
    // Who has what on the playhead's count (UI-35). Not while the show plays, as the field's
    // readout isn't: the counts would be a blur
    const has = useMemo(
        () => (playing ? null : hasNow(kind, commands)),
        [playing, kind, commands],
    );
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
    const blocked = reason !== undefined;
    const adds = useAddsTo(kind, commands, blocked, choice);
    const edit = useMemo(
        () => (choice && !blocked ? commands.planChoice(choice) : null),
        [choice, blocked, commands],
    );
    // Where the add menu opens when no counts were marked on a row
    const addWrap = useRef<HTMLSpanElement>(null);
    const addButton = useMemo(
        () => ({
            get current() {
                return addWrap.current?.querySelector("button") ?? null;
            },
        }),
        [],
    );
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

    /** Who in the subject has what these choices set; nobody unless the subject is split */
    const havingOf = (options: readonly CueOption[]) =>
        idsWith(
            has,
            options.map((o) => choiceKey(o.choice)),
        );
    /** What a chip's number does, in words: "Select the 12 with Flag" */
    const selectWords = (option: CueOption, count: number) => {
        const { choice } = option;
        if (choice.kind === "visible")
            return t(
                choice.on
                    ? "toolbar.cues.selectVisible"
                    : "toolbar.cues.selectHidden",
                { count },
            );
        if (choice.kind === "facing")
            return t("toolbar.cues.selectFacing", {
                count,
                name: option.label,
            });
        if (isLibraryChoice(choice))
            return t("toolbar.cues.selectPose", { count, name: option.label });
        if (option === words.usual)
            return t("toolbar.cues.selectOwn", { count });
        if (option === words.nothing)
            return t("toolbar.cues.selectNothing", { count });
        return t("toolbar.cues.selectWith", { count, name: option.label });
    };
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
        const having = havingOf([option]);
        return (
            <CueChip
                key={option.key}
                testId={`cue-chip-${option.key}`}
                on={isOn(option)}
                disabledReason={reason ?? fitReason(option)}
                onPreview={(on) => setPointed(on ? option.choice : null)}
                onChoose={() => commands.choose(option.choice)}
                lead={dot(option)}
                count={
                    having.length > 0
                        ? {
                              ids: having,
                              label: selectWords(option, having.length),
                              testId: `cue-count-${option.key}`,
                          }
                        : null
                }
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

    const itemOf = (option: CueOption): ChipRowItem => {
        const having = havingOf([option]).length;
        return {
            key: option.key,
            label: (
                <>
                    {toneOf(option) && <span className="size-8" />}
                    {option.flag && <span className="size-16" />}
                    {option.label}
                    {having > 0 && <CountRuler count={having} />}
                </>
            ),
            chip: chip(option),
            on: isOn(option) ? option.label : null,
            count: having,
        };
    };
    const familyItem = (family: EquipmentFamilyOptions): ChipRowItem => {
        const held =
            family.options.find((o) => commands.chosen(o.choice))?.label ??
            null;
        const tone = familyTone(family);
        const having = havingOf(family.options);
        return {
            key: family.family,
            label: (
                <>
                    {tone && <span className="size-8" />}
                    {held ?? family.label}
                    <span className="w-12" />
                    {having.length > 0 && <CountRuler count={having.length} />}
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
                    count={
                        having.length > 0
                            ? {
                                  ids: having,
                                  label: t("toolbar.cues.selectWith", {
                                      count: having.length,
                                      name: family.label,
                                  }),
                                  testId: `cue-count-${family.family}`,
                              }
                            : null
                    }
                />
            ),
            folded: (
                <section className="flex w-full flex-wrap gap-4">
                    <h5 className="text-sub text-text-subtitle w-full pt-4">
                        {family.label}
                    </h5>
                    {family.options.map(chip)}
                </section>
            ),
            on: held,
            count: having.length,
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
        on: null,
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
            className="flex w-full min-w-0 items-center gap-8"
            data-testid={`cue-tab-${kind}`}
        >
            <AddButton wrap={addWrap} />
            <CueAddMenu
                kind={kind}
                commands={commands}
                words={words}
                button={addButton}
            />
            {nobodyFits ? (
                // Nothing to list: nobody it is about holds anything with a position here
                <span
                    data-testid="cue-no-fit"
                    className="text-sub text-text-subtitle min-w-0 flex-1 truncate"
                    title={nobodyFits}
                >
                    {nobodyFits}
                </span>
            ) : (
                <ChipRow
                    items={items[kind]()}
                    onMoreClosed={() => setPointed(null)}
                />
            )}
            {/* Nothing can be added where nobody holds anything: the line before this one says why */}
            {adds && !nobodyFits && (
                // It has only the room the chips leave: cut short before a chip folds away, and
                // gone where there's too little to say anything. In the touch panel, whose rows
                // wrap, it takes a line of its own
                <span className="touch:basis-full @container min-w-0 flex-1 basis-0">
                    <span
                        data-testid="cue-adds-to"
                        title={adds}
                        className="text-sub text-text-subtitle block truncate @max-[120px]:hidden"
                    >
                        {adds}
                    </span>
                </span>
            )}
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
            <CueValueSettings
                kind={kind}
                commands={commands}
                disabledReason={reason}
            />
            <CueSettings kind={kind} commands={commands} words={words} />
        </div>
    );
}

/**
 * A family of instruments, folded into one chip; it names the one everyone holds. Its dot is the
 * family's color in the lanes, and its count (`ChipCount`) is everyone with anything in it.
 */
function FamilyChip({
    family,
    held,
    tone,
    reason,
    onClosed,
    chip,
    count,
}: {
    family: EquipmentFamilyOptions;
    held: string | null;
    tone: LaneTone | null;
    reason: string | undefined;
    onClosed: () => void;
    chip: (option: CueOption) => React.ReactNode;
    count: ChipCountProps | null;
}) {
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const menu = (
        <Popover.Root
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                if (!next) onClosed();
            }}
        >
            <Popover.Trigger
                ref={trigger}
                disabled={reason !== undefined}
                data-testid={`cue-family-${family.family}`}
                className={clsx(
                    CHIP_CLASS,
                    count && SPLIT_MAIN_CLASS,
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
    if (!count) return menu;
    return (
        <span className={SPLIT_SHELL_CLASS}>
            {menu}
            <ChipCount
                {...count}
                onKeyboardSelect={() =>
                    requestAnimationFrame(() => trigger.current?.focus())
                }
            />
        </span>
    );
}
