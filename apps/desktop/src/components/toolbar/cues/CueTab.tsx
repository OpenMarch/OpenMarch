/**
 * A cue tab in the toolbar: Position, Posture, Facing, Equipment or Visible. One row, the same
 * for every kind: the
 * typed box, then what the selection can do as chips (what they do now is in the accent color),
 * then the settings of the cue being changed. Position lists only what fits who it is about on
 * this count (UI-36): one group's values as chips, or a chip with a menu per group. Pointing at a chip, or typing, previews it on the
 * field; choosing it sets it at the playhead, or changes the picked cue (`CueCommands.choose`).
 *
 * The row says which of the two a choice will do (docs/timeline/ui.md, UI-30): a quiet line after
 * the chips, "Adds to Trumpet 24 at Page 4 count 3", while it adds a cue; the chips outlined in
 * the accent color after "Change to" while it changes the picked one.
 *
 * Beside the typed box is the Step entry switch (UI-34): while it's on, the playhead moves on after
 * each entry that adds a cue, and the line says so ("…, then steps 1 count"). In the Position tab
 * the Toss tool's switch is next to it (UI-38), with its settings at the row's end while it's on.
 *
 * The chips also answer "who has what on this count" (UI-35). Each one whose value the lanes draw
 * in a color starts with a dot of that color, so the row is the lanes' legend. While the people
 * the tab is about (the selected, or everyone) are split between values, each chip someone has
 * ends with how many, and that number is a button that selects them (`ChipParts.tsx`).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
    ArrowArcRightIcon,
    ArrowLineRightIcon,
    CaretDownIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { cueLibraryValue, type PerformerCarry } from "@openmarch/core";
import { SegmentedTextSwitch } from "@openmarch/ui";
import { FlagPicture } from "@/components/assets/FlagPicture";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { useIsPlaying } from "@/context/IsPlayingContext";
import {
    isLibraryChoice,
    type CueChoice,
    type CueKind,
} from "@/cues/cueChoice";
import { useCuePreviewStore } from "@/cues/cuePreview";
import { useCueStepStore } from "@/cues/cueStepStore";
import { TOSS_CARRIES, TOSS_ROTATIONS } from "@/cues/cueToss";
import { useCueTossStore } from "@/cues/cueTossStore";
import { hasNow, performersOnly, takersOf } from "@/cues/doesNow";
import { carriesAt, poseToneOf } from "@/cues/libraryCues";
import { equipmentValueOfChoice } from "@/cues/equipment";
import { valueTone, type LaneTone } from "@/cues/kindRows";
import { choiceKey, idsWith } from "@/cues/whoHasWhat";
import {
    useCueCommands,
    type CueCommands,
    type CueEntry,
    type EntryPlan,
} from "@/cues/useCueCommands";
import { runAction } from "@/shortcuts/registry";
import { useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import ToolbarSection from "../ToolbarSection";
import { useWhoNamer } from "@/cues/useWhoNamer";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import ActionButton from "@/shortcuts/ActionButton";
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
import CueValueSettings from "./CueValueSettings";
import CueTypedBox from "./CueTypedBox";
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

/** A plain entry of each kind: what a chip enters, for how far the playhead steps after one */
const PLAIN: Record<CueKind, CueChoice> = {
    position: { kind: "position", value: "builtin:horn.up" },
    posture: { kind: "posture", value: "builtin:posture.neutral" },
    facing: { kind: "facing", choice: { kind: "front" } },
    equipment: { kind: "equipment", choice: "usual" },
    visible: { kind: "visible", on: true },
};

/**
 * What choosing will do while it adds a cue: who it's for and where ("Adds to Trumpet 24 at Page 4
 * count 3"). Null while nothing can be chosen (the chips say why) or a choice changes the picked cue.
 *
 * While Step entry is on (UI-34) it ends with how far the playhead then moves on: one count, or
 * the counts of `choice`, what is typed or pointed at ("…, then steps 8 counts"). Not at the
 * show's end, where the playhead stays.
 */
function useAddsTo(
    kind: CueKind,
    commands: CueCommands,
    blocked: boolean,
    choice: CueChoice | null,
    /** What is typed, as it would be entered: who it reaches and how far the playhead steps */
    entry: EntryPlan | null,
): string | null {
    const { t } = useTranslate();
    const namer = useWhoNamer();
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    if (blocked || commands.editing?.type === kind) return null;
    // A Position value is written only for who it fits (UI-36): the line names them
    const ids =
        choice?.kind === kind && isLibraryChoice(choice)
            ? (entry?.ids ?? commands.reaches(choice))
            : performersOnly(kind)
              ? commands.selectedIds
              : commands.facingIds;
    if (ids.length === 0) return null;
    const { name, count, counted } = namer(ids);
    const who = counted ? name : t("cues.who.named", { name, count });
    const beat = beats?.findIndex((b) => b.id === commands.beatId) ?? -1;
    const where = beat < 0 ? null : beatWhere(beat, pageBoxes);
    const step = entry ? entry.step : commands.stepAfter(choice ?? PLAIN[kind]);
    if (step && step.to !== null)
        return where
            ? t("toolbar.cues.addsToStep", {
                  who,
                  where: translateTimelineText(where),
                  count: step.counts,
              })
            : t("toolbar.cues.addsToNoWhereStep", { who, count: step.counts });
    return where
        ? t("toolbar.cues.addsTo", { who, where: translateTimelineText(where) })
        : t("toolbar.cues.addsToNoWhere", { who });
}

/**
 * The Step entry switch (UI-34), beside the typed box in every cue tab: pressed while the playhead
 * moves on after each entry. It runs the `cueStepEntry` action, as the palette does.
 */
function StepToggle() {
    const { t } = useTranslate();
    const on = useCueStepStore((s) => s.on);
    return (
        <ActionButton
            action="cueStepEntry"
            toggleState={on ? "off" : "on"}
            hint={t("toolbar.cues.stepHint")}
            aria-pressed={on}
            data-testid="cue-step-toggle"
            // The chips' look, and their in-effect color while it's on
            className={clsx(
                CHIP_CLASS,
                "touch:h-44 touch:px-14 aria-pressed:bg-accent/15 aria-pressed:text-accent",
                !on && "hover:bg-text/10",
            )}
        >
            <ArrowLineRightIcon size={16} />
            {t("toolbar.cues.step")}
        </ActionButton>
    );
}

/**
 * The Toss tool's switch (UI-38, UI-39), beside Step in the Position tab: while pressed, the tab
 * shows the tool's settings (Rotations and "Toss here") and Enter tosses at the playhead. It runs
 * the `cueTossTool` action, as the palette and its key do. The lanes take no toss drag (UI-39).
 */
function TossToggle() {
    const { t } = useTranslate();
    const on = useCueTossStore((s) => s.on);
    return (
        <ActionButton
            action="cueTossTool"
            toggleState={on ? "off" : "on"}
            hint={t("toolbar.cues.tossHint")}
            aria-pressed={on}
            data-testid="cue-toss-toggle"
            className={clsx(
                CHIP_CLASS,
                "touch:h-44 touch:px-14 aria-pressed:bg-accent/15 aria-pressed:text-accent",
                !on && "hover:bg-text/10",
            )}
        >
            <ArrowArcRightIcon size={16} />
            {t("toolbar.cues.toss")}
        </ActionButton>
    );
}

/**
 * The Toss tool's own settings, while it's on (UI-38): Rotations, where someone selected has a
 * double (rifles), and a button that tosses on the playhead's count, which is how a tablet does
 * what Enter does. Each runs an action, so the palette makes the same choice.
 *
 * `compact`, beside a picked cue's settings: the row never wraps, so with the mouse layout it
 * keeps only the Rotations switch (Enter still tosses at the playhead). The touch panel's rows
 * wrap, so there it keeps everything.
 */
function TossSettings({
    commands,
    compact,
}: {
    commands: CueCommands;
    compact: boolean;
}) {
    const { t } = useTranslate();
    const rotations = useCueTossStore((s) => s.rotations);
    const double = commands.tossGroups().some((group) => group.hasDouble);
    return (
        <ToolbarSection
            aria-label={t("toolbar.cues.tossSettingsLabel")}
            data-testid="cue-toss-settings"
            data-compact={compact || undefined}
            className={clsx(
                "shrink-0 gap-12 px-12",
                compact && !double && "touch:flex hidden",
            )}
        >
            {double && (
                <span
                    title={
                        compact ? t("toolbar.cues.tossRotations") : undefined
                    }
                    className="text-body flex items-center gap-6 whitespace-nowrap"
                >
                    <span className={clsx(compact && "touch:inline hidden")}>
                        {t("toolbar.cues.tossRotations")}
                    </span>
                    <SegmentedTextSwitch
                        ariaLabel={t("toolbar.cues.tossRotations")}
                        testId="cue-toss-rotations"
                        className="shrink-0 flex-nowrap"
                        selected={String(rotations)}
                        setSelected={(turns) =>
                            Number(turns) !== rotations &&
                            runAction("cueTossDouble")
                        }
                        options={TOSS_ROTATIONS.map((turns) => ({
                            value: String(turns),
                            testId: `cue-toss-rotations-${turns}`,
                            label: t("toolbar.cues.tossTurns", {
                                count: turns,
                            }),
                        }))}
                    />
                </span>
            )}
            <ActionButton
                action="cueTossAtPlayhead"
                data-testid="cue-toss-here"
                className={clsx(
                    "text-body whitespace-nowrap",
                    compact && "touch:inline-block hidden",
                )}
            >
                {t("toolbar.cues.tossHere")}
            </ActionButton>
        </ToolbarSection>
    );
}

/**
 * The color the lanes draw a choice's bars in, or null for one with no color of its own: Facing,
 * "Their own instrument" (its bar takes each performer's own color) and a show's flag (which has
 * its picture).
 */
function toneOf(option: CueOption): LaneTone | null {
    const { choice } = option;
    if (choice.kind === "visible") return choice.on ? "on" : "off";
    if (isLibraryChoice(choice)) return poseToneOf(choice.value);
    if (choice.kind !== "equipment" || choice.choice === "usual" || option.flag)
        return null;
    return valueTone(equipmentValueOfChoice(choice.choice)) ?? null;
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
    // A choice changes the picked cue (`editableCue`) rather than adding one
    const changing = commands.editing?.type === kind;
    const words = useCueWords(commands.show?.flags);
    // Position (UI-36): what the people a choice would reach hold on its count. They are the
    // selected, or with nobody selected everyone; while a choice changes the picked Position
    // cue, that cue's performers on its own count
    const held = useMemo((): ReadonlySet<PerformerCarry> | null => {
        const { show, count, editing } = commands;
        if (!show || count === null) return null;
        const cue = editing?.type === "position" ? editing : null;
        const ids = cue
            ? cue.marcherIds
            : commands.selectedIds.length > 0
              ? commands.selectedIds
              : takersOf("position", show);
        return carriesAt(
            show.compiled,
            ids,
            cue ? (show.countOfBeat.get(cue.beatId) ?? count) : count,
        );
    }, [commands]);
    // The groups with something for them: the others aren't listed, and can't be typed
    const positionGroups = useMemo(
        () =>
            words.pose.position.filter(
                (group) =>
                    held === null || held.has(group.family as PerformerCarry),
            ),
        [words, held],
    );
    const typedWords = useMemo(
        () => [
            ...words.words,
            ...positionGroups.flatMap((group) => group.words),
            ...words.pose.posture.flatMap((group) => group.words),
        ],
        [words, positionGroups],
    );
    // What's pointed at, and what's typed: the typed one shows while nothing is pointed at
    const [pointed, setPointed] = useState<CueChoice | null>(null);
    const [typed, setTyped] = useState<CueEntry | null>(null);
    const choice = pointed ?? typed?.choice ?? null;
    const blocked = reason !== undefined;
    // What is typed, as it would be entered: every group's toss, each repeat (UI-37, UI-38)
    const entry = useMemo(
        () =>
            typed && !pointed && !blocked ? commands.planEntry(typed) : null,
        [typed, pointed, blocked, commands],
    );
    const adds = useAddsTo(kind, commands, blocked, choice, entry);
    const edit = useMemo(
        () =>
            entry
                ? entry.edit
                : choice && !blocked
                  ? commands.planChoice(choice)
                  : null,
        [entry, choice, blocked, commands],
    );
    // The Toss tool (UI-38): offered while someone the tab is about holds something to toss
    const animate = useIsAnimateMode();
    const tossOn = useCueTossStore((s) => s.on) && animate;
    const canToss =
        kind === "position" &&
        animate &&
        (tossOn || TOSS_CARRIES.some((carry) => held?.has(carry)));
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
                  commands.selectedIds.length > 0 || changing
                      ? "toolbar.cues.noPositionSelected"
                      : "toolbar.cues.noPositionAnyone",
              )
            : null;
    // A value that shows only on holds (a kneel), while it is what they do, or what is pointed
    // at or typed: the line says so, since on the counts where they travel nothing shows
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
            // The first is the one pointed at or typed; the rest count while in effect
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
            <CueTypedBox
                kind={kind}
                words={typedWords}
                disabledReason={reason}
                onTyped={setTyped}
                onChoose={commands.enterTyped}
                planOf={commands.planEntry}
            />
            <StepToggle />
            {canToss && <TossToggle />}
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
                    lead={changing ? t("toolbar.cues.changeTo") : undefined}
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
            {canToss && tossOn && (
                <TossSettings
                    commands={commands}
                    // The picked cue's settings line shows beside it
                    compact={commands.cue?.type === kind}
                />
            )}
            <CueValueSettings
                kind={kind}
                commands={commands}
                disabledReason={reason}
            />
            <CueSettings kind={kind} commands={commands} />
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
