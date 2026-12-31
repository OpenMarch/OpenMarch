import {
    useEffect,
    useMemo,
    useRef,
    useState,
    useSyncExternalStore,
} from "react";
import { useTranslate } from "@tolgee/react";
import {
    SegmentedTextSwitch,
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerButton,
} from "@openmarch/ui";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {
    CaretDownIcon,
    CheckIcon,
    DotsThreeIcon,
    MinusIcon,
    PlusIcon,
    TrashIcon,
    XIcon,
} from "@phosphor-icons/react";
import clsx from "clsx";
import { FlagPicture } from "@/components/assets/FlagPicture";
import { CueMenuContent } from "@/components/timeline/cues/CueMenu";
import { useKindWords } from "@/components/timeline/cues/rows/kindWords";
import {
    MENU_CONTENT_CLASS,
    MENU_ITEM_CLASS,
} from "@/components/ui/popupClasses";
import { Tip } from "@/components/ui/Tip";
import type { DatabaseCue } from "@/db-functions/cues";
import { addEntries, writtenValue } from "@/cues/cueAdd";
import type { CueKind } from "@/cues/cueChoice";
import { cueLibraryValue, VISIBLE_OFF } from "@openmarch/core";
import { transitionForTurn, turnCounts } from "@/cues/cueEdges";
import { equipmentValueOfChoice } from "@/cues/equipment";
import {
    isLibraryKind,
    isMomentaryValue,
    isTossValue,
    leadCounts,
    tossCounts,
    tossRange,
    tossRotations,
    transitionForLead,
} from "@/cues/libraryCues";
import { tossName } from "@/cues/libraryValueName";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { deleteRemoves, type CueCommands } from "@/cues/useCueCommands";
import { useWhoNamer } from "@/cues/useWhoNamer";
import { useTimingObjects } from "@/hooks/useTimingObjects";
import ActionButton from "@/shortcuts/ActionButton";
import {
    isActionEnabled,
    runAction,
    subscribeToActionHandlers,
} from "@/shortcuts/registry";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { beatWhere } from "@/timeline/timelineRangeWords";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import ToolbarSection from "../ToolbarSection";
import { LegendDot } from "./ChipParts";
import { CHIP_CLASS } from "./ChipRow";
import { toneOf } from "./cueOptionTone";
import {
    cueCandidates,
    CUE_WHO_ACTIONS,
    useSay,
    type CueWords,
} from "./useCueWords";

/**
 * The picked cue's settings, at the end of its cue tab (docs/timeline/ui.md, UI-40). Left to
 * right, the same for every kind:
 *
 * - who and where it is;
 * - **what it is**, a button that changes it to another value its performers can do there;
 * - **its counts**, "− N +": a toss's or spin's own, the counts a held value's change takes
 *   before it (0 is a snap), a turn's, or how long equipment lasts;
 * - for a toss, **Rotations** "− N +", up to what its thing takes. They follow the counts
 *   until they are set here, then stay as set;
 * - who a change is for, the cue's menu, delete and Done.
 *
 * It is outlined in the accent color while the selection is of the cue and the playhead is on
 * it. When the cue was made for more than the selected performers, a switch says who a change
 * is for (UI-30): "Only Trumpet 24", who then get a cue of their own on its count, or "All
 * Brass 68". It starts on Only each time a cue is picked. The trash follows the switch (UI-31):
 * on Only it takes the selected out of the cue ("Remove Trumpet 24 from this cue"), on All it
 * deletes the cue; so the switch's "Remove selected" button isn't shown beside it.
 *
 * Its More button opens the cue's menu, the one its bar shows in the lane (UI-32). With several
 * cues picked ("Pick all like this", or a run written by Same again), the line says how many in
 * place of where, and keeps only what reaches them all.
 */
export default function CueSettings({
    kind,
    commands,
    words,
}: {
    kind: CueKind;
    commands: CueCommands;
    /** What the tab offers: what the cue can be changed to */
    words: CueWords;
}) {
    const { t } = useTranslate();
    const pickedId = useCueSelectionStore((s) => s.cueId);
    const pick = useCueSelectionStore((s) => s.pick);
    const beats = useTimingObjects()?.beats;
    const pageBoxes = useTimelineSelectionStore((s) => s.pageBoxes);
    const namer = useWhoNamer();
    const cue = commands.cue;
    if (!cue || pickedId !== cue.id || cue.type !== kind) return null;
    // Every cue a change reaches: the picked one, and the others picked with it (UI-32)
    const picked = commands.picked.length > 0 ? commands.picked : [cue];
    const several = picked.length > 1;
    const editing = commands.editing?.id === cue.id;
    // The selected part of a cue made for more: the switch then names both
    const part = editing ? commands.part : null;
    // The who button names them already while they're the ones selected
    const theirs =
        commands.facingIds.length === cue.marcherIds.length &&
        commands.facingIds.every((id) => cue.marcherIds.includes(id));
    const where = beatWhere(
        beats?.findIndex((b) => b.id === cue.beatId) ?? 0,
        pageBoxes,
    );
    const named = (ids: readonly number[], label?: string | null) => {
        const { name, count, counted } = namer(ids, label);
        return counted ? name : t("cues.who.named", { name, count });
    };
    // What the trash removes, said on it while the switch shows: the selected, or the cue
    const leaving = deleteRemoves(commands);
    const deleteWords = several
        ? leaving
            ? t("actions.cues.removeFromCues", {
                  who: named(leaving),
                  count: picked.length,
              })
            : t("actions.cues.deleteCues", { count: picked.length })
        : !part
          ? undefined
          : leaving
            ? t("actions.cues.removeFromCue", { who: named(leaving) })
            : t("toolbar.cues.deleteThisCue");
    return (
        <ToolbarSection
            aria-label={t("toolbar.cues.settingsLabel")}
            data-testid="cue-settings"
            data-editing={editing || undefined}
            data-picked={picked.length}
            className={clsx(
                "shrink-0 gap-12 px-12",
                editing && "border-accent",
            )}
        >
            <span className="text-body touch:items-center flex items-baseline gap-6 whitespace-nowrap">
                {!theirs && !part && (
                    <span className="max-w-144 truncate @max-[1100px]:max-w-80">
                        {/* One naming rule (UI-30): the name the switch and the lanes give
                            them. Beside "3 cues" it goes without its count of performers: two
                            numbers in a row read as one */}
                        {several
                            ? namer(cue.marcherIds, cue.label).name
                            : named(cue.marcherIds, cue.label)}
                    </span>
                )}
                <span
                    data-testid={several ? "cue-settings-count" : undefined}
                    className={clsx(
                        "text-sub",
                        editing ? "text-accent" : "text-text-subtitle",
                    )}
                >
                    {/* Several sit on several counts: how many they are says more than one's */}
                    {several
                        ? t("toolbar.cues.pickedCount", {
                              count: picked.length,
                          })
                        : where
                          ? translateTimelineText(where)
                          : t("timeline.readout.home")}
                </span>
            </span>
            <ValueChanger
                kind={kind}
                cue={cue}
                commands={commands}
                words={words}
            />
            {kind === "facing" && (
                <TurnCounts cues={picked} commands={commands} />
            )}
            {kind === "equipment" && (
                <Lasts cues={picked} commands={commands} />
            )}
            {isLibraryKind(kind) && (
                <PoseCounts cues={picked} commands={commands} />
            )}
            {kind === "position" && (
                <Rotations cues={picked} commands={commands} />
            )}
            {part && (
                <ChangeScope
                    cue={cue}
                    part={part}
                    scope={commands.scope}
                    named={named}
                />
            )}
            {/* With all of them selected, removing them is what delete does; and with the switch
                showing, the trash removes them on Only. They change one cue: not for several */}
            {CUE_WHO_ACTIONS.filter(
                (action) =>
                    !several &&
                    (action === "cueAddSelected" || (!theirs && !part)),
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
            {/* One group, so that where the line wraps (a narrow tablet panel) the three move to
                the next row together, at its end, and Done is never left on a row of its own */}
            <div className="touch:ml-auto touch:gap-0 flex shrink-0 items-center gap-12">
                {/* The menu's commands are for one cue */}
                {!several && <MoreCommands kind={kind} cue={cue} />}
                <ActionButton
                    action="cueDelete"
                    data-testid="cue-settings-delete"
                    data-removes={
                        part ? (leaving ? "selected" : "cue") : undefined
                    }
                    tooltip={deleteWords}
                    className="touch:min-h-44 touch:min-w-44 touch:justify-center"
                >
                    <TrashIcon size={16} />
                </ActionButton>
                <Tip label={t("toolbar.cues.done")}>
                    <button
                        type="button"
                        aria-label={t("toolbar.cues.done")}
                        className="hover:text-accent focus-visible:text-accent touch:min-h-44 touch:min-w-44 flex items-center justify-center outline-hidden"
                        onClick={() => pick(null)}
                    >
                        <XIcon size={16} />
                    </button>
                </Tip>
            </div>
        </ToolbarSection>
    );
}

/**
 * The picked cue's menu, from the toolbar (UI-32): the same one its bar opens in the lane on a
 * right-click or long press, so every cue command has one home, in reach without finding the bar.
 */
function MoreCommands({ kind, cue }: { kind: CueKind; cue: DatabaseCue }) {
    const { t } = useTranslate();
    const [open, setOpen] = useState(false);
    // The menu closing puts focus back on the button, which would open its tooltip over the
    // toolbar: it stays quiet until the pointer comes or goes, or the focus leaves
    const [used, setUsed] = useState(false);
    const label = t("toolbar.cues.moreCommands");
    return (
        <DropdownMenu.Root
            open={open}
            onOpenChange={(next) => {
                setOpen(next);
                setUsed(true);
            }}
            modal={false}
        >
            <Tip label={label} disabled={open || used}>
                <DropdownMenu.Trigger asChild>
                    <button
                        type="button"
                        aria-label={label}
                        data-testid="cue-settings-more"
                        onPointerEnter={() => setUsed(false)}
                        onPointerLeave={() => setUsed(false)}
                        onBlur={() => setUsed(false)}
                        className={clsx(
                            "hover:text-accent focus-visible:text-accent touch:min-h-44 touch:min-w-44 flex shrink-0 items-center justify-center outline-hidden",
                            open && "text-accent",
                        )}
                    >
                        <DotsThreeIcon size={16} weight="bold" />
                    </button>
                </DropdownMenu.Trigger>
            </Tip>
            <CueMenuContent
                kind={kind}
                cue={cue}
                align="end"
                onClose={() => setOpen(false)}
            />
        </DropdownMenu.Root>
    );
}

/**
 * Who a change to a cue wider than the selection is for: only the selected, or everyone in it.
 * Each choice runs its own action, so the palette and a shortcut make the same choice.
 */
function ChangeScope({
    cue,
    part,
    scope,
    named,
}: {
    cue: DatabaseCue;
    part: readonly number[];
    scope: CueCommands["scope"];
    /** Names performers with how many they are ("Trumpet 24") */
    named: (ids: readonly number[], label?: string | null) => string;
}) {
    const { t } = useTranslate();
    const option = (value: CueCommands["scope"], words: string) => ({
        value,
        testId: `cue-scope-${value}`,
        label: (
            <span
                title={words}
                className="block max-w-128 truncate @max-[1100px]:max-w-96"
            >
                {words}
            </span>
        ),
    });
    return (
        <SegmentedTextSwitch
            ariaLabel={t("toolbar.cues.scopeLabel")}
            testId="cue-scope"
            // One line: a second would make the toolbar taller and move the field
            className="shrink-0 flex-nowrap"
            selected={scope}
            setSelected={(value) =>
                runAction(
                    value === "all"
                        ? "cueChangeWholeCue"
                        : "cueChangeOnlySelected",
                )
            }
            options={[
                option(
                    "only",
                    t("toolbar.cues.scopeOnly", { who: named(part) }),
                ),
                option(
                    "all",
                    t("toolbar.cues.scopeAll", {
                        who: named(cue.marcherIds, cue.label),
                    }),
                ),
            ]}
        />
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
    "hover:bg-text/10 focus-visible:ring-accent touch:size-44 flex size-22 items-center justify-center rounded-full outline-hidden focus-visible:ring-2 disabled:opacity-50";

/** The one answer `cues` all give, or null when they differ */
function shared<T>(cues: readonly DatabaseCue[], of: (cue: DatabaseCue) => T) {
    const first = of(cues[0]!);
    return cues.every((cue) => of(cue) === first) ? { value: first } : null;
}

/** How long a count asked for by + or − is stepped from before the saved one is trusted again */
const ASKED_MS = 1500;

/**
 * What + and − step from. The saved count shows only after its write lands and the cues are read
 * again, so a second quick click that stepped from it would ask for the same count twice and lose
 * a step. Each click steps from the count the last one asked for, until the saved count is that
 * count, other cues are picked, or the clicks have stopped.
 */
function useStepFrom(counts: number | null, key: string) {
    const asked = useRef<number | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    useEffect(() => {
        asked.current = null;
    }, [key]);
    useEffect(() => {
        if (asked.current === counts) asked.current = null;
    }, [counts]);
    useEffect(() => () => clearTimeout(timer.current), []);
    return {
        from: () => asked.current ?? counts,
        ask: (next: number) => {
            asked.current = next;
            clearTimeout(timer.current);
            timer.current = setTimeout(() => {
                asked.current = null;
            }, ASKED_MS);
        },
    };
}

/**
 * How many counts the turn takes: 0 is instant. It ends on the cue's count. With several cues
 * picked whose turns differ, the field is empty until a number is typed, which they all then take.
 */
function TurnCounts({
    cues,
    commands,
}: {
    /** The picked cues: the first is the one picked first */
    cues: readonly DatabaseCue[];
    commands: CueCommands;
}) {
    const { t } = useTranslate();
    const same = shared(cues, (cue) => turnCounts(cue.transition));
    const counts = same ? same.value : null;
    const shown = counts === null ? "" : String(counts);
    const key = cues.map((cue) => cue.id).join(",");
    const [text, setText] = useState(shown);
    useEffect(() => setText(shown), [shown, key]);
    const set = (next: number) => {
        if (!Number.isFinite(next) || next < 0) {
            setText(shown);
            return;
        }
        commands.editTurn({ transition: transitionForTurn(Math.round(next)) });
    };
    const steps = useStepFrom(counts, key);
    const step = (by: number) => {
        const from = steps.from();
        if (from === null || from + by < 0) return;
        steps.ask(from + by);
        set(from + by);
    };
    return (
        <span className="text-body flex items-center gap-4 whitespace-nowrap">
            {t("toolbar.cues.turnOver")}
            <button
                type="button"
                aria-label={t("toolbar.cues.turnFewer")}
                disabled={counts === null || counts === 0}
                className={STEP_CLASS}
                onClick={() => step(-1)}
            >
                <MinusIcon size={12} />
            </button>
            <input
                data-testid="cue-settings-turn"
                aria-label={t("toolbar.cues.turnLabel")}
                data-mixed={counts === null || undefined}
                inputMode="numeric"
                value={text}
                placeholder={counts === null ? "–" : undefined}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => {
                    // Left empty while they differ, they stay as they are
                    if (text === shown) return;
                    set(Number(text || 0));
                }}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="rounded-6 border-stroke bg-fg-2 text-body focus:border-accent touch:h-44 touch:w-44 h-26 w-32 border text-center outline-hidden"
            />
            <button
                type="button"
                aria-label={t("toolbar.cues.turnMore")}
                disabled={counts === null}
                className={STEP_CLASS}
                onClick={() => step(1)}
            >
                <PlusIcon size={12} />
            </button>
            {t("toolbar.cues.turnCounts", { count: counts ?? 0 })}
        </span>
    );
}

/**
 * A Position or Posture cue's counts (UI-36). A lasting one changes over the counts before it
 * ("Over 4 counts"; 0 is a snap), ending on its count as a Facing turn does. A toss or spin takes
 * its own counts ("For 2 counts", at least 1). With several cues picked whose counts differ, the
 * field is empty until a number is typed, which they all then take.
 */
function PoseCounts({
    cues,
    commands,
}: {
    /** The picked cues: the first is the one picked first */
    cues: readonly DatabaseCue[];
    commands: CueCommands;
}) {
    const { t } = useTranslate();
    // Picked together they are alike (the same value): all tosses, or all lasting
    const toss = cues[0]!.length !== null;
    const same = shared(cues, (cue) => {
        const value = cueLibraryValue(cue.value);
        return isMomentaryValue(value) || cue.length !== null
            ? tossCounts(value, cue.length)
            : leadCounts(value, cue.transition);
    });
    const counts = same ? same.value : null;
    const least = toss ? 1 : 0;
    const shown = counts === null ? "" : String(counts);
    const key = cues.map((cue) => cue.id).join(",");
    const [text, setText] = useState(shown);
    useEffect(() => setText(shown), [shown, key]);
    // A lasting change can't start before its performers' cue before it ends (UI-36): the most
    // counts it can take, as a typed lead-in and the lane's lead-in drag have it
    const most = toss ? null : commands.leadRoom();
    const atMost = most !== null && counts !== null && counts >= most;
    const set = (next: number) => {
        if (!Number.isFinite(next) || next < least) {
            setText(shown);
            return;
        }
        if (toss) {
            commands.setLength(Math.round(next));
            return;
        }
        // A number typed past the limit is shortened to it
        const fits = most === null ? next : Math.min(next, most);
        if (Math.round(fits) === counts) setText(shown);
        else commands.setTransition(transitionForLead(fits));
    };
    const steps = useStepFrom(counts, key);
    const step = (by: number) => {
        // From the count the last click asked for, so quick clicks can't pass the limit either
        const from = steps.from();
        if (from === null || from + by < least) return;
        if (by > 0 && most !== null && from + by > most) return;
        steps.ask(from + by);
        set(from + by);
    };
    const label = t(
        toss ? "toolbar.cues.tossLabel" : "toolbar.cues.changeLabel",
    );
    return (
        <span
            data-testid="cue-settings-pose"
            data-sort={toss ? "toss" : "lasting"}
            className="text-body flex items-center gap-4 whitespace-nowrap"
        >
            {toss
                ? t("toolbar.cues.tossFor")
                : counts === 0
                  ? t("toolbar.cues.snap")
                  : t("toolbar.cues.changeOver")}
            <button
                type="button"
                aria-label={t("toolbar.cues.turnFewer")}
                disabled={counts === null || counts <= least}
                className={STEP_CLASS}
                onClick={() => step(-1)}
            >
                <MinusIcon size={12} />
            </button>
            <input
                data-testid="cue-settings-counts"
                aria-label={label}
                data-mixed={counts === null || undefined}
                inputMode="numeric"
                value={text}
                placeholder={counts === null ? "–" : undefined}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => {
                    // Left empty while they differ, they stay as they are
                    if (text === shown) return;
                    set(Number(text || least));
                }}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="rounded-6 border-stroke bg-fg-2 text-body focus:border-accent touch:h-44 touch:w-44 h-26 w-32 border text-center outline-hidden"
            />
            {/* At the limit it is greyed out and says why (not `disabled`, which shows no tip) */}
            <Tip label={atMost ? t("cues.reason.leadLimit") : undefined}>
                <button
                    type="button"
                    data-testid="cue-settings-counts-more"
                    aria-label={t("toolbar.cues.turnMore")}
                    disabled={counts === null}
                    aria-disabled={atMost || undefined}
                    className={clsx(
                        STEP_CLASS,
                        atMost && "cursor-not-allowed opacity-50",
                    )}
                    onClick={() => step(1)}
                >
                    <PlusIcon size={12} />
                </button>
            </Tip>
            {/* A snap has no counts to name */}
            {(toss || counts !== 0) &&
                t("toolbar.cues.turnCounts", { count: counts ?? 0 })}
        </span>
    );
}

/**
 * A toss's rotations (UI-40): how many times it turns in the air, from 1 to what its thing takes
 * (a rifle 10, a sabre 6, a flag 4). Shown only for tosses. A new toss turns once a count, and
 * keeps doing so as its counts change until the number is set here; then it stays as set. With
 * several tosses picked that differ, the field is empty until a number is typed.
 */
function Rotations({
    cues,
    commands,
}: {
    /** The picked cues: the first is the one picked first */
    cues: readonly DatabaseCue[];
    commands: CueCommands;
}) {
    const { t } = useTranslate();
    const values = cues.map((cue) => cueLibraryValue(cue.value));
    const tosses = values.every(isTossValue);
    const same = shared(cues, (cue) =>
        tossRotations(cueLibraryValue(cue.value), cue.settings),
    );
    const turns = tosses && same ? same.value : null;
    // What every picked toss takes: the least of their most
    const most = Math.min(...values.map((value) => tossRange(value).max));
    const shown = turns === null ? "" : String(turns);
    const key = cues.map((cue) => cue.id).join(",");
    const [text, setText] = useState(shown);
    useEffect(() => setText(shown), [shown, key]);
    const steps = useStepFrom(turns, key);
    if (!tosses) return null;
    const set = (next: number) => {
        if (!Number.isFinite(next) || next < 1) {
            setText(shown);
            return;
        }
        // A number typed past the most is the most
        const fits = Math.min(Math.round(next), most);
        if (fits === turns) setText(shown);
        else commands.setRotations(fits);
    };
    const step = (by: number) => {
        const from = steps.from();
        if (from === null || from + by < 1 || from + by > most) return;
        steps.ask(from + by);
        set(from + by);
    };
    const atMost = turns !== null && turns >= most;
    const label = t("toolbar.cues.rotations");
    return (
        <span
            data-testid="cue-settings-rotations"
            data-most={most}
            className="text-body flex items-center gap-4 whitespace-nowrap"
        >
            {label}
            <button
                type="button"
                data-testid="cue-settings-rotations-fewer"
                aria-label={t("toolbar.cues.rotationsFewer")}
                disabled={turns === null || turns <= 1}
                className={STEP_CLASS}
                onClick={() => step(-1)}
            >
                <MinusIcon size={12} />
            </button>
            <input
                data-testid="cue-settings-rotations-count"
                aria-label={label}
                data-mixed={turns === null || undefined}
                inputMode="numeric"
                value={text}
                placeholder={turns === null ? "–" : undefined}
                onChange={(e) => setText(e.target.value)}
                onBlur={() => {
                    // Left empty while they differ, they stay as they are
                    if (text === shown) return;
                    set(Number(text || 1));
                }}
                onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="rounded-6 border-stroke bg-fg-2 text-body focus:border-accent touch:h-44 touch:w-44 h-26 w-32 border text-center outline-hidden"
            />
            {/* At the most it is grayed out and says why (not `disabled`, which shows no tip) */}
            <Tip
                label={
                    atMost
                        ? t("cues.reason.rotationsMost", { count: most })
                        : undefined
                }
            >
                <button
                    type="button"
                    data-testid="cue-settings-rotations-more"
                    aria-label={t("toolbar.cues.rotationsMore")}
                    disabled={turns === null}
                    aria-disabled={atMost || undefined}
                    className={clsx(
                        STEP_CLASS,
                        atMost && "cursor-not-allowed opacity-50",
                    )}
                    onClick={() => step(1)}
                >
                    <PlusIcon size={12} />
                </button>
            </Tip>
        </span>
    );
}

/**
 * What the picked cue is, as a button that changes it (UI-40): its menu lists what its
 * performers can do on its count, as the add menu does, with the one it is checked. Picking
 * another changes the cue (`CueCommands.revalue`), for everyone in it or, on Only, the selected.
 * A toss is named plainly: its rotations have their own field beside it.
 */
function ValueChanger({
    kind,
    cue,
    commands,
    words,
}: {
    kind: CueKind;
    cue: DatabaseCue;
    commands: CueCommands;
    words: CueWords;
}) {
    const { t } = useTranslate();
    const say = useSay();
    const { show } = commands;
    const kindWords = useKindWords(show);
    const [open, setOpen] = useState(false);
    const { candidates, options } = useMemo(
        () => cueCandidates(kind, words),
        [kind, words],
    );
    const count = show?.countOfBeat.get(cue.beatId);
    const entries = useMemo(
        () =>
            show && count !== undefined
                ? addEntries({
                      show,
                      ids: cue.marcherIds,
                      count,
                      candidates,
                      merge: false,
                  })
                : [],
        [show, count, cue.marcherIds, candidates],
    );
    const value = cueLibraryValue(cue.value);
    const name = isTossValue(value)
        ? tossName(1, say)
        : kindWords.words(kind).value({
              key: "",
              value: cue.value,
              isDefault: false,
              settings: cue.settings,
          });
    const tone = kindWords.tone(
        kind,
        { key: "", value: cue.value, isDefault: false },
        cue.marcherIds[0],
    );
    const label = t("toolbar.cues.changeWhat", { name });
    /** Whether a line is what the cue already is */
    const isNow = (key: string) => {
        const choice = options.get(key)?.choice;
        if (!choice) return false;
        switch (choice.kind) {
            case "visible":
                return (cue.value === VISIBLE_OFF) === !choice.on;
            case "facing":
                return cue.value === `builtin:facing.${choice.choice.kind}`;
            case "equipment":
                return (
                    choice.choice !== "usual" &&
                    equipmentValueOfChoice(choice.choice) === cue.value
                );
            default:
                // An old double is the one toss (`offeredToss`)
                return (
                    writtenValue(choice) ===
                    writtenValue({ kind: choice.kind, value: cue.value ?? "" })
                );
        }
    };
    return (
        <DropdownMenu.Root open={open} onOpenChange={setOpen} modal={false}>
            <Tip label={label} disabled={open}>
                <DropdownMenu.Trigger
                    data-testid="cue-settings-what"
                    aria-label={label}
                    disabled={entries.length === 0}
                    className={clsx(
                        CHIP_CLASS,
                        "border-stroke bg-fg-2 touch:h-44 enabled:hover:bg-text/10 max-w-176 border @max-[1100px]:max-w-128",
                        open && "border-accent",
                    )}
                >
                    {tone && <LegendDot tone={tone} />}
                    <span className="truncate">{name}</span>
                    <CaretDownIcon size={12} className="shrink-0" />
                </DropdownMenu.Trigger>
            </Tip>
            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    align="start"
                    sideOffset={6}
                    collisionPadding={8}
                    data-testid="cue-settings-what-menu"
                    className={clsx(MENU_CONTENT_CLASS, "min-w-176")}
                >
                    {entries.map((entry, i) => {
                        const option = options.get(entry.key);
                        if (!option) return null;
                        const optionTone = toneOf(option);
                        const heading =
                            entry.group !== null &&
                            entry.group !== (entries[i - 1]?.group ?? null);
                        const now = isNow(entry.key);
                        return (
                            <div key={entry.key} className="contents">
                                {heading && (
                                    <DropdownMenu.Label className="text-micro text-text-subtitle px-8 pt-6 pb-2 font-medium tracking-[0.04em] uppercase select-none">
                                        {entry.group}
                                    </DropdownMenu.Label>
                                )}
                                <DropdownMenu.Item
                                    data-testid={`cue-what-${entry.key}`}
                                    data-now={now || undefined}
                                    className={clsx(
                                        MENU_ITEM_CLASS,
                                        "touch:min-h-44",
                                    )}
                                    onSelect={() =>
                                        commands.revalue(
                                            entry.writes[0]!.choice,
                                        )
                                    }
                                >
                                    {optionTone ? (
                                        <LegendDot tone={optionTone} />
                                    ) : (
                                        option.flag && (
                                            <FlagPicture
                                                hash={option.flag.thumbnail}
                                                className="size-14 shrink-0"
                                            />
                                        )
                                    )}
                                    <span className="min-w-0 flex-1 truncate">
                                        {option.label}
                                    </span>
                                    {now && (
                                        <CheckIcon
                                            size={14}
                                            className="text-accent shrink-0"
                                        />
                                    )}
                                </DropdownMenu.Item>
                            </div>
                        );
                    })}
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

const LENGTHS = [1, 2, 4, 8, 16] as const;
const LASTING = "lasting";

/** No one length to show: the select then shows its label ("Mixed lengths") */
const MIXED = "";

/**
 * How long equipment lasts: until their next change, or some counts. With several cues picked
 * whose lengths differ it says so, and a choice gives them all that length.
 */
function Lasts({
    cues,
    commands,
}: {
    /** The picked cues: the first is the one picked first */
    cues: readonly DatabaseCue[];
    commands: CueCommands;
}) {
    const { t } = useTranslate();
    const same = shared(cues, (cue) => cue.length);
    const lengths = [
        ...new Set([
            ...LENGTHS,
            ...cues.flatMap((cue) => (cue.length === null ? [] : [cue.length])),
        ]),
    ].sort((a, b) => a - b);
    const nameOf = (length: number | null) =>
        length === null
            ? t("toolbar.cues.untilNext")
            : t("cues.lane.forCounts", { count: length });
    return (
        <Select
            value={
                !same
                    ? MIXED
                    : same.value === null
                      ? LASTING
                      : String(same.value)
            }
            onValueChange={(value) => {
                if (value === MIXED) return;
                commands.setLength(value === LASTING ? null : Number(value));
            }}
        >
            <SelectTriggerButton
                label={same ? nameOf(same.value) : t("toolbar.cues.lastsMixed")}
                data-testid="cue-settings-lasts"
                data-mixed={!same || undefined}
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
