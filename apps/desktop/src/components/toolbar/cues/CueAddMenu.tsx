/**
 * The add menu (docs/timeline/ui.md, UI-40, UI-41): what the people some counts were marked for can do
 * there. Counts are marked on a lane's row (a drag across it, or a click), or it opens on the
 * playhead's count for the selection from the cue tab's Add button; then one line is picked and
 * it is written, as one undo step, and the cue it makes is picked.
 *
 * - Its heading says what will happen once, in full (UI-43): who, which counts, and what they
 *   go back to ("Brass 26 · Page 1, counts 9–40 · then back to Horns down"). Under it is how
 *   long it lasts, a two-way choice set by how the counts were marked and changed there: "From
 *   here on" (a click) or "For N counts, then back" (a drag), with N stepped, typed, or set to
 *   2, 4, 8 or 16 in one tap. A facing has its turn's counts there instead. Counts typed in the
 *   box are the ones written, so the heading follows them as they are typed.
 * - Its filter box narrows the lines by name, and takes counts with the name as the Type box
 *   did: "toss 6x" is a toss of six rotations, "down 2" Horns down for 2 counts, "rifle 8" a
 *   rifle for 8, "drop 2 x4" four drop spins back to back.
 * - Each line is a name, since the heading says how long (UI-43), with only what is the line's
 *   own: how many of the row's people it fits when that isn't all of them ("26 of 48"), the
 *   counts the body takes to get there ("takes 2 counts"), and a toss's or spin's own counts
 *   where the heading says "From here on". With counts typed in the box, each line says exactly
 *   what it would write, as before (UI-41): "lasts 2 counts, then back", "6 counts".
 * - Opened by a click on what the row's people hold, its first line is that cue ("Horns down,
 *   since Page 3, count 16"): picking it picks the cue, as a click on its name does.
 * - People holding different things (a Color Guard row) get one Toss that writes each group its
 *   own, then each group's values under its own heading.
 * - Opened from the + after a picked toss or spin, "Same again" is its first line, and the other
 *   tosses and spins come before what is held: what likely comes next (UI-43).
 *
 * The arrow keys move through the lines and Enter picks; Escape closes it and lets go of the
 * counts. The line in hand is previewed on the field. The menu always adds: the picked cue is
 * changed from its own settings line.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import {
    ArrowsClockwiseIcon,
    CursorClickIcon,
    MagnifyingGlassIcon,
    MinusIcon,
    PlusIcon,
} from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { SegmentedTextSwitch } from "@openmarch/ui";
import { takersOf } from "@/cues/doesNow";
import clsx from "clsx";
import { cueLibraryValue } from "@openmarch/core";
import { FlagPicture } from "@/components/assets/FlagPicture";
import Shortcut from "@/components/ui/Shortcut";
import {
    addEntries,
    addLanding,
    TOSS_KEY,
    typedEntries,
    type AddEntry,
    type AddLanding,
    type AddWrite,
} from "@/cues/cueAdd";
import {
    addHow,
    FOR_COUNTS,
    useCueAddStore,
    type AddAt,
    type AddTiming,
} from "@/cues/cueAddStore";
import type { CueChoice, CueKind } from "@/cues/cueChoice";
import { useCuePreviewStore } from "@/cues/cuePreview";
import { isMomentaryChoice, parseCueText, readCueText } from "@/cues/cueText";
import { formatDegrees } from "@/cues/facing";
import {
    isTossValue,
    ROTATIONS,
    rotationsFor,
    tossRotations,
} from "@/cues/libraryCues";
import { libraryCueName, tossName } from "@/cues/libraryValueName";
import { useCountsWhere } from "@/cues/useCountsWhere";
import { useHasNamer } from "@/cues/useHasNamer";
import { NO_POSE, whoHasWhat } from "@/cues/whoHasWhat";
import type { CueCommands } from "@/cues/useCueCommands";
import { useWhoNamer } from "@/cues/useWhoNamer";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { LegendDot } from "./ChipParts";
import { toneOf } from "./cueOptionTone";
import {
    cueCandidates,
    useSay,
    type CueOption,
    type CueWords,
} from "./useCueWords";

type Words = CueWords;

/** One line of the menu as it is drawn */
interface Line {
    readonly key: string;
    readonly label: string;
    /** What it would write, said quietly at its end: "10 counts", "over 4 counts" */
    readonly says: string | null;
    /** Why it would write less than was asked, or can't be picked */
    readonly note: string | null;
    readonly disabled: boolean;
    /** Its heading, drawn above the first line of each group */
    readonly group: string | null;
    readonly option?: CueOption;
    readonly run: () => void;
    /** What it would write, for the field's preview */
    readonly writes?: readonly AddWrite[];
    readonly times?: number;
    readonly again?: boolean;
    /** What the row's people hold on the count clicked: the line picks it */
    readonly covered?: boolean;
    /** The counts it would be there for, from the first marked count; null when it lasts */
    readonly span?: number | null;
}

/** A place on screen as Radix reads an anchor */
const rectOf = (box: {
    x: number;
    y: number;
    width: number;
    height: number;
}): DOMRect =>
    ({
        ...box,
        top: box.y,
        left: box.x,
        right: box.x + box.width,
        bottom: box.y + box.height,
        toJSON: () => box,
    }) as DOMRect;

export default function CueAddMenu({
    kind,
    commands,
    words,
    button,
}: {
    kind: CueKind;
    commands: CueCommands;
    words: Words;
    /** The cue tab's Add button: where the menu opens when no counts were marked on a row */
    button: React.RefObject<HTMLElement | null>;
}) {
    const marked = useCueAddStore((s) => s.at);
    const close = useCueAddStore((s) => s.close);
    const at = marked?.kind === kind ? marked : null;
    // Counts marked for a tab that has since closed are let go of
    useEffect(() => () => useCueAddStore.getState().close(), [kind]);
    const anchor = useMemo(
        () => ({
            current: {
                getBoundingClientRect: () =>
                    at?.anchor
                        ? rectOf(at.anchor)
                        : (button.current?.getBoundingClientRect() ??
                          rectOf({ x: 0, y: 0, width: 0, height: 0 })),
            },
        }),
        [at?.anchor, button],
    );
    const touch = useIsTouchMode();
    // Where it was opened from, kept past its closing: the counts are let go of by then
    const fromToolbar = useRef(false);
    if (at) fromToolbar.current = at.anchor === null;
    return (
        <Popover.Root
            open={at !== null}
            onOpenChange={(open) => {
                if (!open) close();
            }}
        >
            <Popover.Anchor virtualRef={anchor} />
            <Popover.Portal>
                <Popover.Content
                    side="bottom"
                    align="start"
                    sideOffset={touch ? 10 : 6}
                    collisionPadding={8}
                    aria-label={undefined}
                    data-testid="cue-add-menu"
                    data-kind={kind}
                    // The filter box takes the keyboard itself (`Body`)
                    onOpenAutoFocus={(e) => e.preventDefault()}
                    // A finger's long press opens it as the finger lifts, and the browser then
                    // gives the keyboard to what was pressed (the timeline): that is no reason
                    // to close. A press outside and Escape close it
                    onFocusOutside={(e) => e.preventDefault()}
                    onCloseAutoFocus={(e) => {
                        // From the toolbar the keyboard goes back to its button; from a row
                        // it goes to nothing, so the app's own keys work at once. This runs a
                        // moment after the menu closed: if a key has opened it again by then,
                        // the keyboard stays in it (focus on the button would close it)
                        e.preventDefault();
                        if (
                            fromToolbar.current &&
                            useCueAddStore.getState().at === null
                        )
                            button.current?.focus();
                    }}
                    className="bg-modal text-text rounded-6 border-stroke shadow-modal backdrop-blur-32 touch:w-344 z-50 flex max-h-[var(--radix-popover-content-available-height)] w-300 max-w-[calc(100vw-16px)] flex-col overflow-hidden border"
                >
                    {at && (
                        <Body
                            kind={kind}
                            at={at}
                            commands={commands}
                            words={words}
                            close={close}
                        />
                    )}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}

const STEP_CLASS =
    "hover:bg-text/10 focus-visible:ring-accent touch:size-44 flex size-22 shrink-0 items-center justify-center rounded-full outline-hidden focus-visible:ring-2 disabled:opacity-40";

function Body({
    kind,
    at,
    commands,
    words,
    close,
}: {
    kind: CueKind;
    at: AddAt;
    commands: CueCommands;
    words: Words;
    close: () => void;
}) {
    const { t } = useTranslate();
    const say = useSay();
    const touch = useIsTouchMode();
    const namer = useWhoNamer();
    const { show } = commands;
    const where = useCountsWhere(show);
    const setLength = useCueAddStore((s) => s.setLength);
    const setHow = useCueAddStore((s) => s.setHow);
    const has = useHasNamer(show);
    const preview = useCuePreviewStore((s) => s.preview);
    const [text, setText] = useState("");
    const [active, setActive] = useState(0);
    const box = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    // A finger has no keys until it asks for them: the box waits for a tap
    useEffect(() => {
        if (!touch) box.current?.focus();
    }, [touch]);

    const spot = useMemo(
        () => commands.spotFor(kind, at),
        [commands, kind, at],
    );
    const { candidates, options } = useMemo(
        () => cueCandidates(kind, words),
        [kind, words],
    );
    const entries = useMemo(
        () =>
            show && spot
                ? addEntries({
                      show,
                      ids: spot.ids,
                      count: spot.count,
                      candidates,
                  })
                : [],
        [show, spot, candidates],
    );

    /** What a line can be typed as: its name, then its value's short forms */
    const typedAs = useMemo(() => {
        const short = new Map<string, string[]>();
        for (const group of [...words.pose.position, ...words.pose.posture])
            for (const word of group.words) {
                if (word.choice.kind === "facing") continue;
                const key = JSON.stringify(word.choice);
                short.set(key, [...(short.get(key) ?? []), word.text]);
            }
        for (const word of words.words) {
            const key = JSON.stringify(word.choice);
            short.set(key, [...(short.get(key) ?? []), word.text]);
        }
        return (entry: AddEntry): readonly string[] =>
            entry.key === TOSS_KEY
                ? [tossName(1, say)]
                : [
                      ...(options.get(entry.key)
                          ? [options.get(entry.key)!.label]
                          : []),
                      ...entry.writes.flatMap(
                          (write) =>
                              short.get(JSON.stringify(write.choice)) ?? [],
                      ),
                  ];
    }, [words, options, say]);

    // Counts, rotations or "x4" typed with the name: the lines then say what they would write
    const countsTyped = useMemo(() => {
        const parts = readCueText(text);
        return (
            parts !== null &&
            (parts.counts !== null ||
                parts.rotations !== null ||
                parts.times !== null)
        );
    }, [text]);
    const lines = useMemo((): Line[] => {
        if (!show || !spot) return [];
        const out: Line[] = [];
        /** What a landing says of itself (exactly what is written), and why it is less than asked */
        const said = (
            landing: AddLanding | null,
            times: number,
            /** How many of the marked people it is written for */
            fits: number,
        ) => {
            if (!landing) return { says: null, note: null, span: null };
            const { how, counts } = landing;
            const lasting = landing.choice.kind !== "facing";
            // With counts typed, exactly what it would write. Otherwise the heading says how
            // long, and a line says only what is its own (UI-43)
            const base = countsTyped
                ? how === "for" && counts !== null
                    ? t("cues.add.for", { count: counts })
                    : how === "back" && counts !== null
                      ? t("cues.add.back", { count: counts })
                      : how === "over" && counts !== null
                        ? t(lasting ? "cues.add.fromOver" : "cues.add.over", {
                              count: counts,
                          })
                        : how === "from"
                          ? t("cues.add.from")
                          : null
                : how === "over" && counts !== null
                  ? t("cues.add.over", { count: counts })
                  : how === "for" && counts !== null && spot.held !== true
                    ? // A toss or spin where the heading says "From here on": its own counts
                      t("cues.add.for", { count: counts })
                    : null;
            const timed =
                base !== null && times > 1
                    ? t("cues.add.times", { what: base, times })
                    : base;
            // Not everyone the counts were marked for can take it: how many it is for
            const some =
                fits < spot.ids.length
                    ? t("cues.add.fitsOf", {
                          count: fits,
                          total: spot.ids.length,
                      })
                    : null;
            return {
                span:
                    (how === "for" || how === "back") && counts !== null
                        ? counts * times
                        : null,
                says:
                    some !== null && timed !== null
                        ? t("cues.add.saysBoth", { fits: some, what: timed })
                        : (some ?? timed),
                note:
                    landing.cutFrom !== null
                        ? t("cues.add.leadCut", { count: landing.cutFrom })
                        : null,
            };
        };
        /** A toss by the rotations it would be written with; anything else by its name */
        const nameOf = (
            entry: AddEntry,
            landings: readonly (AddLanding | null)[],
        ): string => {
            const turns = new Set(
                landings.map((landing) => {
                    const choice = landing?.choice;
                    if (choice?.kind !== "position") return null;
                    const value = cueLibraryValue(choice.value);
                    if (!isTossValue(value)) return null;
                    const given = choice.settings?.[ROTATIONS];
                    return typeof given === "number"
                        ? tossRotations(value, choice.settings)
                        : rotationsFor(value, landing?.counts ?? 1);
                }),
            );
            const [only] = [...turns];
            if (turns.size === 1 && only != null) return tossName(only, say);
            return entry.key === TOSS_KEY
                ? tossName(1, say)
                : (options.get(entry.key)?.label ?? entry.key);
        };
        const covered = at.covered;
        if (covered && text.trim() === "")
            out.push({
                key: "held",
                label: covered.name,
                says: t("cues.add.since", {
                    where: where(
                        covered.since,
                        covered.since + 1,
                        kind === "facing",
                    ),
                }),
                note: null,
                disabled: false,
                group: null,
                covered: true,
                run: () => commands.pickCues(covered.cueIds),
            });
        if (at.again && text.trim() === "") {
            const room = commands.repeatRoom();
            const tail = commands.tail?.cues[0];
            if (tail)
                out.push({
                    key: "again",
                    label: t("cues.add.sameAgain"),
                    says: libraryCueName(tail.value, tail.settings, say),
                    note:
                        room && room.copies > 0
                            ? null
                            : t(
                                  room?.stoppedBy === "next"
                                      ? "cues.add.againNoRoomNext"
                                      : "cues.add.againNoRoomEnd",
                              ),
                    disabled: !(room && room.copies > 0),
                    group: null,
                    again: true,
                    run: () => commands.repeat(2),
                });
        }
        const found = typedEntries({ entries, wordsOf: typedAs, text });
        // After a toss or spin (the +), what likely comes next is first (UI-43): the other
        // tosses and spins, then what is held. Only where the lines have no headings to keep
        // together, and not while the box is typed in, which sorts by what matches
        const next =
            at.again &&
            text.trim() === "" &&
            found.every(({ entry }) => entry.group === null)
                ? [
                      ...found.filter(({ writes }) =>
                          writes.every((write) =>
                              isMomentaryChoice(write.choice),
                          ),
                      ),
                      ...found.filter(
                          ({ writes }) =>
                              !writes.every((write) =>
                                  isMomentaryChoice(write.choice),
                              ),
                      ),
                  ]
                : found;
        for (const typed of next) {
            const { entry, writes, times } = typed;
            const landings = writes.map((write) =>
                addLanding(show, spot, write),
            );
            const plan =
                times > 1 ? commands.addPlan(spot, writes, times) : null;
            const { says, note, span } = said(
                landings[0] ?? null,
                plan?.times ?? 1,
                new Set(writes.flatMap((write) => write.ids)).size,
            );
            out.push({
                key: entry.key,
                label: nameOf(entry, landings),
                says,
                span,
                note: typed.noCounts
                    ? t("cues.add.noCounts")
                    : plan?.stoppedBy
                      ? t(
                            plan.stoppedBy === "next"
                                ? "cues.add.fitsNext"
                                : "cues.add.fitsEnd",
                            { count: plan.times },
                        )
                      : note,
                disabled: typed.noCounts,
                group: entry.group,
                option: options.get(entry.key),
                writes,
                times,
                run: () => commands.add(spot, writes, times),
            });
        }
        // An angle is typed, not listed: "90", "45° 4"
        const angle =
            kind === "facing" ? parseCueText(text, [], "facing") : null;
        if (angle && "choice" in angle && angle.choice.kind === "facing") {
            const choice: CueChoice = angle.choice;
            const writes = [{ choice, ids: spot.ids }];
            const landing = addLanding(show, spot, writes[0]!);
            out.push({
                key: "angle",
                label:
                    choice.choice.kind === "angle"
                        ? formatDegrees(choice.choice.degrees)
                        : t("cues.facing.angle"),
                ...said(landing, 1, spot.ids.length),
                disabled: false,
                group: null,
                writes,
                run: () => commands.add(spot, writes),
            });
        }
        return out;
    }, [
        show,
        spot,
        at.again,
        at.covered,
        where,
        text,
        countsTyped,
        entries,
        typedAs,
        options,
        commands,
        kind,
        say,
        t,
    ]);

    const hand = Math.min(active, Math.max(0, lines.length - 1));
    const inHand = lines[hand];
    // The line in hand shows on the field, as a chip pointed at does
    const edit = useMemo(
        () =>
            inHand?.writes && spot && !inHand.disabled
                ? (commands.addPlan(spot, inHand.writes, inHand.times)?.edit ??
                  null)
                : null,
        [inHand, spot, commands],
    );
    useEffect(() => preview(edit), [preview, edit]);
    useEffect(() => () => preview(null), [preview]);
    useEffect(() => {
        list.current
            ?.querySelector(`[data-line="${hand}"]`)
            ?.scrollIntoView?.({ block: "nearest" });
    }, [hand]);

    // Counts typed with a name are the ones written: the heading, the stepper's number and the
    // row's outline follow them as they are typed (UI-41)
    const typedCounts = countsTyped ? (inHand?.span ?? null) : null;
    const setTyped = useCueAddStore((s) => s.setTyped);
    useEffect(() => setTyped(typedCounts), [setTyped, typedCounts]);
    // How long it lasts (UI-43): the menu's two-way choice, or the counts typed in the box. A
    // facing has no such choice: its counts are its turn's
    const timed = kind !== "facing";
    const how: AddTiming = !timed || typedCounts !== null ? "for" : addHow(at);
    const length = typedCounts ?? (how === "from" ? 1 : at.length);
    const pick = (line: Line | undefined) => {
        if (!line || line.disabled) return;
        line.run();
        close();
    };
    const last = Math.max(
        1,
        show ? show.beatIds.length - (spot?.count ?? 0) : 1,
    );
    const setCounts = (counts: number) =>
        setLength(Math.max(1, Math.min(Math.round(counts), last)));
    const step = (by: number) => setCounts(length + by);
    // What they go back to when it ends (UI-43): what they have on the count after it, as the
    // show stands. Said when they all have the same; else that each goes back to their own
    const then = useMemo(() => {
        if (!timed || !show || !spot) return null;
        if (how === "from") return t("cues.add.untilChanged");
        const groups = whoHasWhat({
            kind,
            compiled: show.compiled,
            cues: show.cues,
            takers: spot.ids,
            selectedIds: spot.ids,
            count: Math.min(
                spot.count + length,
                Math.max(0, show.beatIds.length - 1),
            ),
        }).groups;
        const [only] = groups;
        if (!only || groups.every((group) => group.key === NO_POSE))
            return t("cues.add.thenBack");
        return groups.length === 1
            ? t("cues.add.thenBackTo", { what: has.group(kind, only) })
            : t("cues.add.thenBackEach");
    }, [timed, show, spot, how, kind, length, has, t]);
    const who = spot ? namer(spot.ids) : null;
    // The whole band is named as its row is (UI-41): "Everyone 48", not "48 performers"
    const everyone =
        show !== null &&
        who !== null &&
        who.counted &&
        who.count === takersOf(kind, show).length;
    const whoText = who
        ? everyone
            ? t("cues.who.named", {
                  name: t("cues.rows.band"),
                  count: who.count,
              })
            : who.counted
              ? who.name
              : t("cues.who.named", { name: who.name, count: who.count })
        : "";
    return (
        <div
            className="flex min-h-0 flex-col"
            onKeyDown={(e) => {
                // The app's own keys (Space, letters) stay out of it
                e.stopPropagation();
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                    e.preventDefault();
                    const by = e.key === "ArrowDown" ? 1 : -1;
                    setActive(
                        (hand + by + lines.length) % Math.max(1, lines.length),
                    );
                } else if (e.key === "Enter") {
                    e.preventDefault();
                    pick(inHand);
                } else if (e.key === "Escape") {
                    e.preventDefault();
                    close();
                }
            }}
        >
            <div
                data-testid="cue-add-where"
                data-how={timed ? how : undefined}
                className="text-sub flex flex-col gap-6 px-12 pt-8 pb-6"
            >
                {/* What will happen, once and in full (UI-43): who, which counts, and what
                    they go back to. It wraps: nothing of it is cut short */}
                <p
                    data-testid="cue-add-head"
                    className="text-text-subtitle leading-snug"
                >
                    <span
                        data-testid="cue-add-who"
                        className="text-text font-medium"
                    >
                        {whoText}
                    </span>
                    {" · "}
                    <span
                        data-testid="cue-add-range"
                        data-count={spot?.count}
                        data-length={length}
                    >
                        {!spot
                            ? t("cues.reason.noCount")
                            : timed
                              ? where(spot.count, spot.count + length, false)
                              : t("cues.add.range", {
                                    where: where(
                                        spot.count,
                                        spot.count + length,
                                        true,
                                    ),
                                    count: length,
                                })}
                    </span>
                    {then !== null && (
                        <>
                            {" · "}
                            <span data-testid="cue-add-then">{then}</span>
                        </>
                    )}
                </p>
                {timed && (
                    // The filter box keeps the keyboard: a press here only chooses
                    <div
                        className="flex flex-col gap-6"
                        onPointerDown={(e) => {
                            if (!(e.target instanceof HTMLInputElement))
                                e.preventDefault();
                        }}
                    >
                        <SegmentedTextSwitch
                            ariaLabel={t("cues.add.howLabel")}
                            testId="cue-add-how"
                            className="flex-nowrap self-start"
                            selected={how}
                            setSelected={(value) => {
                                if (typedCounts === null)
                                    setHow(value as AddTiming, last);
                            }}
                            options={[
                                {
                                    value: "from",
                                    testId: "cue-add-how-from",
                                    label: t("cues.add.howFrom"),
                                    disabled: typedCounts !== null,
                                },
                                {
                                    value: "for",
                                    testId: "cue-add-how-for",
                                    // On "From here on": the counts it would start on
                                    label: t("cues.add.howFor", {
                                        count:
                                            how === "for"
                                                ? length
                                                : at.length > 1
                                                  ? at.length
                                                  : Math.min(FOR_COUNTS, last),
                                    }),
                                },
                            ]}
                        />
                        <Counts
                            counts={how === "for" ? length : null}
                            most={last}
                            locked={typedCounts !== null}
                            set={setCounts}
                            step={step}
                        />
                    </div>
                )}
                {!timed && (
                    <span className="flex items-center gap-2 self-start">
                        <button
                            type="button"
                            data-testid="cue-add-fewer"
                            aria-label={t("cues.add.fewer")}
                            title={t("cues.add.fewer")}
                            disabled={length <= 1 || typedCounts !== null}
                            className={STEP_CLASS}
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={() => step(-1)}
                        >
                            <MinusIcon size={12} />
                        </button>
                        <span
                            aria-hidden
                            className="text-body min-w-16 text-center tabular-nums"
                        >
                            {length}
                        </span>
                        <button
                            type="button"
                            data-testid="cue-add-more"
                            aria-label={t("cues.add.more")}
                            title={t("cues.add.more")}
                            disabled={length >= last || typedCounts !== null}
                            className={STEP_CLASS}
                            onPointerDown={(e) => e.preventDefault()}
                            onClick={() => step(1)}
                        >
                            <PlusIcon size={12} />
                        </button>
                    </span>
                )}
            </div>
            <label className="border-stroke/60 text-text-subtitle touch:h-44 flex h-34 shrink-0 items-center gap-8 border-y px-12">
                <MagnifyingGlassIcon size={14} className="shrink-0" />
                <input
                    ref={box}
                    data-testid="cue-add-filter"
                    aria-label={t("cues.add.filterLabel")}
                    placeholder={t(EXAMPLE[kind])}
                    value={text}
                    onChange={(e) => {
                        setText(e.target.value);
                        setActive(0);
                    }}
                    className="text-body text-text placeholder:text-text-subtitle caret-accent h-full min-w-0 flex-1 bg-transparent outline-hidden"
                />
            </label>
            <div
                ref={list}
                role="listbox"
                aria-label={t("cues.add.listLabel")}
                data-testid="cue-add-list"
                className="flex min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain p-4"
            >
                {lines.length === 0 && (
                    <span
                        data-testid="cue-add-empty"
                        className="text-sub text-text-subtitle px-8 py-6"
                    >
                        {t(
                            text.trim() === ""
                                ? "cues.add.none"
                                : "cues.add.noMatch",
                        )}
                    </span>
                )}
                {lines.map((line, i) => {
                    const heading =
                        line.group !== null &&
                        line.group !== (lines[i - 1]?.group ?? null);
                    const tone = line.option ? toneOf(line.option) : null;
                    return (
                        <div key={line.key} className="contents">
                            {heading && (
                                <span
                                    data-testid="cue-add-heading"
                                    className="text-micro text-text-subtitle px-8 pt-6 pb-2 font-medium tracking-[0.04em] uppercase select-none"
                                >
                                    {line.group}
                                </span>
                            )}
                            <button
                                type="button"
                                role="option"
                                aria-selected={i === hand}
                                aria-disabled={line.disabled || undefined}
                                data-testid={`cue-add-${line.key}`}
                                data-line={i}
                                title={line.note ?? undefined}
                                className={clsx(
                                    "rounded-4 text-body touch:min-h-44 flex min-h-28 shrink-0 cursor-default items-center gap-8 px-8 text-left outline-hidden select-none",
                                    i === hand && "bg-text/10",
                                    line.disabled && "opacity-50",
                                )}
                                onPointerMove={() => {
                                    if (i !== hand) setActive(i);
                                }}
                                // The filter box keeps the keyboard
                                onPointerDown={(e) => e.preventDefault()}
                                onClick={() => pick(line)}
                            >
                                {line.again ? (
                                    <ArrowsClockwiseIcon
                                        size={14}
                                        className="text-text-subtitle shrink-0"
                                    />
                                ) : line.covered ? (
                                    <CursorClickIcon
                                        size={14}
                                        className="text-text-subtitle shrink-0"
                                    />
                                ) : tone ? (
                                    <LegendDot tone={tone} />
                                ) : (
                                    line.option?.flag && (
                                        <FlagPicture
                                            hash={line.option.flag.thumbnail}
                                            className="size-14 shrink-0"
                                        />
                                    )
                                )}
                                <span className="min-w-0 flex-1 truncate">
                                    {line.label}
                                </span>
                                {/* What it would write, then why that is less than asked */}
                                {line.says && !line.disabled && (
                                    <span
                                        data-testid="cue-add-says"
                                        className="text-sub text-text-subtitle shrink-0"
                                    >
                                        {line.says}
                                    </span>
                                )}
                                {line.note && (
                                    <span
                                        data-testid="cue-add-note"
                                        className="text-sub text-text-subtitle max-w-[70%] min-w-0 shrink truncate"
                                    >
                                        {line.note}
                                    </span>
                                )}
                                {line.again && !line.disabled && (
                                    <Shortcut action="cueSameAgain" />
                                )}
                            </button>
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

/** The counts "For N counts" offers in one tap (UI-43) */
const PRESETS = [2, 4, 8, 16] as const;

/**
 * How many counts it lasts (UI-43): stepped by one, typed, or one of the usual ones in a tap.
 * Empty while the choice is "From here on": a number there chooses "For N counts".
 */
function Counts({
    counts,
    most,
    locked,
    set,
    step,
}: {
    /** The counts it lasts; null while it lasts from here on */
    counts: number | null;
    /** The most there is room for before the show ends */
    most: number;
    /** Counts typed in the filter box are in charge */
    locked: boolean;
    set: (counts: number) => void;
    step: (by: number) => void;
}) {
    const { t } = useTranslate();
    const shown = counts === null ? "" : String(counts);
    const [text, setText] = useState(shown);
    useEffect(() => setText(shown), [shown]);
    return (
        <span
            data-testid="cue-add-counts-row"
            className="touch:gap-0 flex items-center gap-2"
        >
            <button
                type="button"
                data-testid="cue-add-fewer"
                aria-label={t("cues.add.fewer")}
                title={t("cues.add.fewer")}
                disabled={counts === null || counts <= 1 || locked}
                className={STEP_CLASS}
                onClick={() => step(-1)}
            >
                <MinusIcon size={12} />
            </button>
            <input
                data-testid="cue-add-counts"
                aria-label={t("cues.add.countsLabel")}
                inputMode="numeric"
                disabled={locked}
                value={text}
                placeholder="–"
                onChange={(e) => {
                    const typed = e.target.value.replace(/[^0-9]/g, "");
                    setText(typed);
                    if (typed !== "" && Number(typed) >= 1) set(Number(typed));
                }}
                onBlur={() => setText(shown)}
                className="rounded-6 border-stroke bg-fg-2 text-body focus:border-accent touch:h-44 touch:w-44 h-22 w-32 border text-center tabular-nums outline-hidden disabled:opacity-60"
            />
            <button
                type="button"
                data-testid="cue-add-more"
                aria-label={t("cues.add.more")}
                title={t("cues.add.more")}
                disabled={(counts !== null && counts >= most) || locked}
                className={STEP_CLASS}
                onClick={() => step(1)}
            >
                <PlusIcon size={12} />
            </button>
            <span className="touch:ml-8 touch:gap-0 ml-6 flex items-center gap-2">
                {PRESETS.map((preset) => (
                    <button
                        key={preset}
                        type="button"
                        data-testid={`cue-add-preset-${preset}`}
                        aria-label={t("cues.add.preset", { count: preset })}
                        aria-pressed={counts === preset}
                        disabled={preset > most || locked}
                        className={clsx(
                            "text-sub hover:bg-text/10 focus-visible:ring-accent touch:h-44 touch:min-w-44 h-22 min-w-26 rounded-full px-4 tabular-nums outline-hidden focus-visible:ring-2 disabled:opacity-40",
                            counts === preset
                                ? "bg-text/10 text-text"
                                : "text-text-subtitle",
                        )}
                        onClick={() => set(preset)}
                    >
                        {preset}
                    </button>
                ))}
            </span>
        </span>
    );
}

/** Each tab's example, so the box shows how counts are written with a name */
const EXAMPLE = {
    position: "cues.add.typePosition",
    posture: "cues.add.typePosture",
    facing: "cues.add.typeFacing",
    equipment: "cues.add.typeEquipment",
    visible: "cues.add.typeVisible",
} as const satisfies Record<CueKind, string>;
