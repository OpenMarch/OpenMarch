/**
 * A cue tab in the toolbar: Equipment, Facing or Visible. One row, the same for every kind: the
 * typed box, then what the selection can do as chips (what they do now is in the accent color),
 * then the settings of the cue being changed. Pointing at a chip, or typing, previews it on the
 * field; choosing it sets it at the playhead, or changes the picked cue (`CueCommands.choose`).
 */
import { useEffect, useMemo, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { FlagPicture } from "@/components/assets/FlagPicture";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { useIsPlaying } from "@/context/IsPlayingContext";
import type { CueChoice, CueKind } from "@/cues/cueChoice";
import { useCuePreviewStore } from "@/cues/cuePreview";
import { useCueCommands, type CueCommands } from "@/cues/useCueCommands";
import ActionButton from "@/shortcuts/ActionButton";
import ChipRow, { CHIP_CLASS, type ChipRowItem } from "./ChipRow";
import CueChip from "./CueChip";
import CueSettings from "./CueSettings";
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
    if (isPlaying)
        return t(
            kind === "facing"
                ? "cues.reason.pausedFacing"
                : kind === "visible"
                  ? "cues.reason.pausedVisible"
                  : "cues.reason.paused",
        );
    if (commands.canChoose(kind)) return undefined;
    return commands.count === null
        ? t("cues.reason.noCount")
        : t("toolbar.cues.pickWho");
}

export default function CueTab({ kind }: { kind: CueKind }) {
    const { t } = useTranslate();
    const commands = useCueCommands();
    const reason = useChooseReason(kind, commands);
    const words = useCueWords(commands.show?.flags);
    // What's pointed at, and what's typed: the typed one shows while nothing is pointed at
    const [pointed, setPointed] = useState<CueChoice | null>(null);
    const [typed, setTyped] = useState<CueChoice | null>(null);
    const choice = pointed ?? typed;
    const blocked = reason !== undefined;
    const edit = useMemo(
        () => (choice && !blocked ? commands.planChoice(choice) : null),
        [choice, blocked, commands],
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

    const chip = (option: CueOption) => (
        <CueChip
            key={option.key}
            testId={`cue-chip-${option.key}`}
            on={isOn(option)}
            disabledReason={reason}
            onPreview={(on) => setPointed(on ? option.choice : null)}
            onChoose={() => commands.choose(option.choice)}
        >
            {option.flag && (
                <FlagPicture hash={option.flag.thumbnail} className="size-16" />
            )}
            {option.label}
        </CueChip>
    );

    const itemOf = (option: CueOption): ChipRowItem => ({
        key: option.key,
        label: (
            <>
                {option.flag && <span className="size-16" />}
                {option.label}
            </>
        ),
        chip: chip(option),
        on: isOn(option) ? option.label : null,
    });
    const familyItem = (family: EquipmentFamilyOptions): ChipRowItem => {
        const held =
            family.options.find((o) => commands.chosen(o.choice))?.label ??
            null;
        return {
            key: family.family,
            label: (
                <>
                    {held ?? family.label}
                    <span className="w-12" />
                </>
            ),
            chip: (
                <FamilyChip
                    family={family}
                    held={held}
                    reason={reason}
                    onClosed={() => setPointed(null)}
                    chip={chip}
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

    // One row that never wraps: a second one would move the field under it
    return (
        <div
            className="flex w-full min-w-0 items-center gap-8"
            data-testid={`cue-tab-${kind}`}
        >
            <CueTypedBox
                kind={kind}
                words={words.words}
                disabledReason={reason}
                onTyped={setTyped}
                onChoose={commands.choose}
            />
            <ChipRow
                items={items[kind]()}
                onMoreClosed={() => setPointed(null)}
            />
            <CueSettings kind={kind} commands={commands} />
        </div>
    );
}

/** A family of instruments, folded into one chip; it names the one everyone holds */
function FamilyChip({
    family,
    held,
    reason,
    onClosed,
    chip,
}: {
    family: EquipmentFamilyOptions;
    held: string | null;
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
                    "disabled:opacity-50",
                    held
                        ? "bg-accent/15 text-accent"
                        : "enabled:hover:bg-text/10",
                )}
            >
                {held ?? family.label}
                <CaretDownIcon size={12} />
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
                    onClick={() => setOpen(false)}
                >
                    {family.options.map(chip)}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
