/**
 * The exact-moves list (docs/timeline/ui.md, UI-39): where a lane's rows say the shortest true
 * thing, the list says everything. Lines by page, then count: the counts, a color dot and the
 * move in words, and who does it. It takes the place of the lane's rows.
 *
 * - Opened from a row's name it lists that row's people; from a ripple, a repeat or a block of
 *   many parts, that block's people, scrolled to where the block is.
 * - The find box narrows it to a drill number ("F7"), a run of them ("F1-6"), a section or a
 *   saved group; a click on a line's "who" narrows it to those people.
 * - One person's list is every move of theirs across all five kinds of cue, each line saying
 *   its kind and who in their section does it with them.
 * - A click on a line moves the playhead to its start and picks its cues, as a click on a
 *   cue's bar does.
 *
 * It reads the same descriptions the rows draw (`exactMoves`), so the two cannot disagree.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { MagnifyingGlassIcon, XIcon } from "@phosphor-icons/react";
import { useVirtualizer } from "@tanstack/react-virtual";
import clsx from "clsx";
import type { CueKind } from "@/cues/cueChoice";
import {
    consolidateRow,
    createWhoNamer,
    type ExactLine,
    type KindHistory,
    type Roster,
} from "@/cues/consolidate";
import { LANE_FILL } from "@/cues/laneTones";
import {
    findPeople,
    itemAtCount,
    listItems,
    pinnedHeadings,
    rowLines,
    type KindLine,
    type OwnCues,
    type ListItem,
} from "@/cues/rows/list";
import { spanAt, type CountSpan } from "@/cues/rows/map";
import { useKindHistory } from "@/cues/rows/useKindHistory";
import { lineWords, whoText } from "@/cues/rows/words";
import type { EditorCues } from "@/cues/useShowCues";
import type { ListTarget } from "@/stores/CueRowsStore";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { LANE_LABEL_INSET } from "../../TimelineBand";
import type { KindWords } from "./kindWords";

/** A line's height and a heading's, in px */
const LINE = 24;
/** A line's height where fingers are used: every line is something to tap, with no room to spare */
const LINE_TOUCH = 44;
const HEADING = 20;
/** The list's own header: its title, the find box and its buttons */
export const LIST_HEADER = 30;

/** Every kind of cue, in the order of Animate's tabs: one person's list covers them all */
const KINDS: readonly CueKind[] = [
    "position",
    "posture",
    "facing",
    "equipment",
    "visible",
];

/** A row the list can be about */
export interface ListRow {
    readonly key: string;
    /** Its name with its head count ("Flags 28") */
    readonly name: string;
    readonly people: readonly number[];
    /** Its own section, when it is one section's row */
    readonly section?: string;
}

export interface MovesListProps {
    kind: CueKind;
    testId: string;
    target: ListTarget;
    /** The row the list is about; null when it is gone (the selection changed) */
    row: ListRow | null;
    /** One person's section, whose list says who does each move with them */
    sectionOf: (id: number) => ListRow | null;
    show: EditorCues;
    roster: Roster;
    history: KindHistory;
    kindWords: KindWords;
    pages: readonly CountSpan[];
    /** The show's rehearsal marks, by the count they start on */
    marks: readonly { readonly count: number; readonly name: string }[];
    width: number;
    height: number;
    /** A click on a line: moves the playhead to its start and picks its cues */
    onLine: (line: ExactLine) => void;
    /** Picks every cue behind the block the list was opened from */
    onPickAll: (cueIds: readonly number[]) => void;
    onSelect: (people: readonly number[]) => void;
    /** "Page 12, counts 1–16" */
    where: (from: number, to: number) => string;
}

const drillOf = (roster: Roster, id: number) => {
    const m = roster.marchers.find((marcher) => marcher.id === id);
    return m ? `${m.drill_prefix}${m.drill_order}` : "";
};

export function MovesList(props: MovesListProps) {
    const { target, row, roster, kindWords } = props;
    const { t } = kindWords;
    const [query, setQuery] = useState("");
    const [narrowed, setNarrowed] = useState<readonly number[] | null>(null);
    const words = kindWords.words(props.kind);
    // The find box names anyone in the show, not only who the list was opened about
    const band = useMemo(
        () => roster.marchers.map((marcher) => marcher.id),
        [roster],
    );
    const found = useMemo(
        () => findPeople(query, roster, band, (name) => words.family(name)),
        [query, roster, band, words],
    );
    // Who was asked for: who a line's "who" narrowed it to, else what the find box names
    const asked = narrowed ?? found;
    // People the row doesn't hold are listed as a row of their own
    const about = useMemo((): ListRow | null => {
        if (!row || asked === null || asked.length === 0) return row;
        const inRow = new Set(row.people);
        if (asked.every((id) => inRow.has(id))) return row;
        return {
            key: `asked:${asked.join(",")}`,
            name: t("cues.who.named", {
                name: whoText(createWhoNamer(roster, band)(asked), words),
                count: asked.length,
            }),
            people: asked,
        };
    }, [row, asked, roster, band, words, t]);
    const everyone = useMemo(() => about?.people ?? [], [about]);
    // Who it lists: who was asked for, else who it was opened about; null for the row as it is
    // drawn
    const people =
        about !== row
            ? asked!.length === 1
                ? asked
                : null
            : (asked ?? target.people);
    const person = people?.length === 1 ? people[0]! : null;
    const who = useMemo(() => {
        if (!about) return "";
        // The find box matching no one, the list is still the one it was opened as
        if (people === null || people.length === 0) return about.name;
        if (person !== null) return drillOf(roster, person);
        return t("cues.who.named", {
            name: whoText(
                createWhoNamer(roster, everyone)(people),
                words,
                about.section,
            ),
            count: people.length,
        });
    }, [about, people, person, roster, everyone, words, t]);
    // The block it was opened from, while it is still about that block's row and has a cue
    // left: once the last one is deleted there is nothing for its words and "Pick" to be about
    // (UI-41)
    const showCues = props.show.cues;
    const opened = target.block;
    const liveBlock = useMemo(() => {
        if (!opened) return undefined;
        const live = new Set(showCues.map((cue) => cue.id));
        const cueIds = opened.cueIds.filter((id) => live.has(id));
        if (cueIds.length === 0) return undefined;
        return cueIds.length === opened.cueIds.length
            ? opened
            : { ...opened, cueIds };
    }, [opened, showCues]);
    const block = about === row ? liveBlock : undefined;
    // Its words and "Pick all" speak for everyone in the block, so they go once the list is
    // narrowed to some of them
    const headed = asked === null ? block : undefined;
    // The count at the top of the lines: a list about other people opens at the same moment
    const moment = useRef<number | undefined>(target.at);
    // The find box names no one in the show
    const nobody = found !== null && found.length === 0;
    const header = (
        <div
            className="border-stroke flex shrink-0 items-center gap-8 border-b px-8"
            style={{ height: LIST_HEADER }}
        >
            <span
                data-testid={`${props.testId}-list-title`}
                className="text-sub text-text max-w-[55%] shrink-0 truncate font-medium"
            >
                {t("cues.rows.list.title", { who })}
            </span>
            {headed && (
                <span
                    data-testid={`${props.testId}-list-block`}
                    className="text-sub text-text-subtitle min-w-0 shrink-[6] truncate"
                >
                    {t("cues.rows.list.titleBlock", {
                        what: headed.text,
                        where: props.where(headed.from, headed.to),
                    })}
                </span>
            )}
            {/* The find box gives way before the title does: who the list is about stays whole */}
            <label className="border-stroke bg-fg-2 rounded-6 ml-auto flex min-w-[96px] shrink-[6] basis-[220px] items-center gap-4 border px-6">
                <MagnifyingGlassIcon
                    size={12}
                    className="text-text-subtitle shrink-0"
                />
                <input
                    data-testid={`${props.testId}-list-find`}
                    aria-label={t("cues.rows.list.findLabel")}
                    placeholder={t("cues.rows.list.find")}
                    value={query}
                    onChange={(e) => {
                        setQuery(e.target.value);
                        setNarrowed(null);
                    }}
                    onKeyDown={(e) => {
                        // Typing here is typing: no shortcut takes its keys
                        e.stopPropagation();
                        if (e.key === "Escape") {
                            setQuery("");
                            setNarrowed(null);
                        }
                    }}
                    className="text-sub touch:h-28 h-20 w-full min-w-0 bg-transparent outline-hidden"
                />
                {(query !== "" || narrowed !== null) && (
                    <button
                        type="button"
                        data-testid={`${props.testId}-list-clear`}
                        aria-label={t("cues.rows.list.clearFind")}
                        title={t("cues.rows.list.clearFind")}
                        className="text-text-subtitle hover:text-text touch:before:absolute touch:before:-inset-12 touch:before:content-[''] relative flex size-14 shrink-0 items-center justify-center rounded-full"
                        onClick={() => {
                            setQuery("");
                            setNarrowed(null);
                        }}
                    >
                        <XIcon size={10} />
                    </button>
                )}
            </label>
            {row && !nobody && (
                <button
                    type="button"
                    data-testid={`${props.testId}-list-select`}
                    className={BUTTON_CLASS}
                    onClick={() => props.onSelect(people ?? everyone)}
                >
                    {t("cues.rows.list.select")}
                </button>
            )}
            {headed && headed.cueIds.length > 0 && (
                <button
                    type="button"
                    data-testid={`${props.testId}-list-pick-all`}
                    className={BUTTON_CLASS}
                    onClick={() => props.onPickAll(headed.cueIds)}
                >
                    {t("cues.rows.list.pickAll", {
                        count: headed.cueIds.length,
                    })}
                </button>
            )}
        </div>
    );
    const section = person === null ? null : props.sectionOf(person);
    // The wheel over the list scrolls the list: the timeline listens for it on the scroller
    // itself, outside React, so it is stopped there too
    const rootRef = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const root = rootRef.current;
        if (!root) return;
        const onWheel = (e: WheelEvent) => {
            if (!e.ctrlKey && !e.metaKey) e.stopPropagation();
        };
        root.addEventListener("wheel", onWheel, { passive: true });
        return () => root.removeEventListener("wheel", onWheel);
    }, []);
    return (
        <div
            ref={rootRef}
            data-testid={`${props.testId}-list`}
            data-who={people === null ? "row" : people.join(",")}
            data-timeline-interactive=""
            className="bg-bg-1 border-stroke text-text flex flex-col border-t"
            // In from the left as a lane's name is, clear of the Lanes button in the corner
            style={{
                width: props.width,
                height: props.height,
                paddingLeft: LANE_LABEL_INSET,
            }}
            // The list is its own: nothing in it moves the playhead or the timeline
            onPointerDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
        >
            {header}
            {!about || nobody ? (
                <Empty
                    testId={props.testId}
                    text={t("cues.rows.list.noMatch")}
                />
            ) : person !== null && section ? (
                <PersonLines
                    {...props}
                    person={person}
                    section={section}
                    onNarrow={setNarrowed}
                    block={block}
                    moment={moment}
                />
            ) : (
                <RowLines
                    {...props}
                    row={about}
                    people={people}
                    onNarrow={setNarrowed}
                    block={block}
                    moment={moment}
                />
            )}
        </div>
    );
}

const BUTTON_CLASS =
    "text-sub text-text border-stroke hover:bg-fg-2 touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-10 touch:before:content-[''] relative shrink-0 rounded-full border px-8 py-[1px] whitespace-nowrap";

function Empty({ testId, text }: { testId: string; text: string }) {
    return (
        <div
            data-testid={`${testId}-list-empty`}
            className="text-sub text-text-subtitle flex flex-1 items-center justify-center"
        >
            {text}
        </div>
    );
}

type Narrow = (ids: readonly number[]) => void;

/** What the lines are given by the list they are in */
interface Shared {
    onNarrow: Narrow;
    /** The block the list was opened from, whose lines are marked */
    block: ListTarget["block"];
    /** The count at the top of the lines, kept from one set of lines to the next */
    moment: { current: number | undefined };
}

/** A row's list, or some of its people's: this lane's kind of cue */
function RowLines({
    row,
    people,
    ...props
}: MovesListProps &
    Shared & {
        row: ListRow;
        people: readonly number[] | null;
    }) {
    const { history, roster, kind } = props;
    const consolidated = useMemo(
        () =>
            consolidateRow(
                { key: row.key, people: row.people },
                history,
                roster,
            ),
        [row, history, roster],
    );
    const own = useOwnCues(props.show);
    const lines = useMemo(
        (): KindLine<CueKind>[] =>
            rowLines(consolidated, people ?? undefined, own).map((line) => ({
                kind,
                ...line,
            })),
        [consolidated, people, kind, own],
    );
    return (
        <Lines
            {...props}
            lines={lines}
            section={row.section}
            everyKind={false}
        />
    );
}

/** Where each stored cue starts and who it is for: a cue that changes nothing is listed there */
function useOwnCues(show: EditorCues): OwnCues {
    return useMemo(() => {
        const cues = new Map(show.cues.map((cue) => [cue.id, cue]));
        return {
            start: (id) => {
                const cue = cues.get(id);
                return cue ? show.countOfBeat.get(cue.beatId) : undefined;
            },
            people: (id) => cues.get(id)?.marcherIds,
        };
    }, [show]);
}

/** One person's list: every kind of cue, and who in their section does each move with them */
function PersonLines({
    person,
    section,
    ...props
}: MovesListProps & Shared & { person: number; section: ListRow }) {
    const { show, roster } = props;
    const position = useKindHistory("position", show);
    const posture = useKindHistory("posture", show);
    const facing = useKindHistory("facing", show);
    const equipment = useKindHistory("equipment", show);
    const visible = useKindHistory("visible", show);
    const own = useOwnCues(show);
    const lines = useMemo(() => {
        const histories = { position, posture, facing, equipment, visible };
        return KINDS.flatMap((kind): KindLine<CueKind>[] => {
            const history = histories[kind];
            if (!history?.has(person)) return [];
            const row = consolidateRow(
                { key: section.key, people: section.people },
                history,
                roster,
            );
            return rowLines(row, [person], own).map((line) => ({
                kind,
                ...line,
            }));
        });
    }, [
        own,
        position,
        posture,
        facing,
        equipment,
        visible,
        person,
        section,
        roster,
    ]);
    return (
        <Lines {...props} lines={lines} section={section.section} everyKind />
    );
}

function Lines({
    lines,
    section,
    everyKind,
    onNarrow,
    testId,
    target,
    kindWords,
    pages,
    marks,
    width,
    height,
    onLine,
    where,
    block,
    moment,
}: Omit<MovesListProps, "row"> &
    Shared & {
        lines: readonly KindLine<CueKind>[];
        section: string | undefined;
        /** One person's list: each line says its kind of cue */
        everyKind: boolean;
    }) {
    const { t } = kindWords;
    const scrollRef = useRef<HTMLDivElement>(null);
    const items = useMemo(
        () => listItems(lines, pages, marks),
        [lines, pages, marks],
    );
    const lineHeight = useIsTouchMode() ? LINE_TOUCH : LINE;
    const virtualizer = useVirtualizer({
        count: items.length,
        getScrollElement: () => scrollRef.current,
        estimateSize: (i) => (items[i]!.type === "line" ? lineHeight : HEADING),
        overscan: 8,
        initialRect: { width, height: height - LIST_HEADER },
    });
    // The sizes are kept by index: a change of input mode sizes them again
    useEffect(() => virtualizer.measure(), [virtualizer, lineHeight]);
    // Opened from a block: its first line is at the top, under its page's heading. And when
    // who it lists changes, it stays on the moment it was showing
    const byHand = useRef(false);
    useEffect(() => {
        // The lines changed under the scroller, which may move it: that is not the user's
        byHand.current = false;
        const at = moment.current;
        if (at === undefined || items.length === 0) return;
        let index = itemAtCount(items, at);
        while (index > 0 && items[index - 1]!.type !== "line") index--;
        virtualizer.scrollToIndex(index, { align: "start" });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [target, items]);
    const scrolling = () => {
        byHand.current = true;
    };
    const onScroll = () => {
        if (!byHand.current) return;
        const top = virtualizer.scrollOffset ?? 0;
        // Scrolled back to the top: the list is at its start, whoever it lists next
        if (top <= 0) {
            moment.current = undefined;
            return;
        }
        for (const v of virtualizer.getVirtualItems()) {
            const item = items[v.index]!;
            if (v.end <= top || item.type !== "line") continue;
            moment.current = item.at;
            return;
        }
    };
    if (items.length === 0)
        return <Empty testId={testId} text={t("cues.rows.list.empty")} />;
    const virtual = virtualizer.getVirtualItems();
    // The headings of the first line in view, pinned over the top as the list scrolls
    const top = virtualizer.scrollOffset ?? 0;
    const pinned = pinnedHeadings(items, virtual, top, HEADING);
    const heading = (item: ListItem<CueKind>) =>
        item.type === "mark" ? (
            <div
                data-testid={`${testId}-list-mark`}
                className="bg-fg-2 text-sub text-text flex h-full items-center px-8 font-medium"
            >
                {item.name}
            </div>
        ) : item.type === "page" ? (
            <div
                data-testid={`${testId}-list-page`}
                className="bg-bg-1 border-stroke text-micro text-text-subtitle flex h-full items-center border-b px-8 font-medium tracking-wide uppercase"
            >
                {item.name === undefined
                    ? item.count === 0
                        ? t("cues.rows.list.start")
                        : t("cues.rows.list.noPage", { count: item.count + 1 })
                    : t("cues.rows.list.page", { page: item.name })}
            </div>
        ) : null;
    const countsOf = (item: ListItem<CueKind> & { type: "line" }) => {
        if (item.line.layer === "held")
            return t("cues.rows.list.countsOn", { from: item.from });
        if (item.to !== null)
            return item.to === item.from
                ? t("cues.rows.list.count", { from: item.from })
                : t("cues.rows.list.counts", {
                      from: item.from,
                      to: item.to,
                  });
        // It ends on a later page
        const last = (item.line.to ?? item.line.from + 1) - 1;
        const page = pages[spanAt(pages, last)];
        return t("cues.rows.list.countsTo", {
            from: item.from,
            page: page?.name ?? "",
            to: last - (page?.from ?? 0) + 1,
        });
    };
    return (
        <div className="relative min-h-0 flex-1">
            <div
                ref={scrollRef}
                onScroll={onScroll}
                onWheel={scrolling}
                onTouchMove={scrolling}
                onPointerDown={scrolling}
                onKeyDown={scrolling}
                data-testid={`${testId}-list-lines`}
                className="absolute inset-0 touch-pan-y overflow-x-hidden overflow-y-auto overscroll-contain"
            >
                <div
                    role="list"
                    className="relative"
                    style={{ height: virtualizer.getTotalSize() }}
                >
                    {virtual.map((v) => {
                        const item = items[v.index]!;
                        const place = {
                            transform: `translateY(${v.start}px)`,
                            height: v.size,
                        };
                        if (item.type !== "line")
                            return (
                                <div
                                    key={item.key}
                                    className="absolute inset-x-0 top-0"
                                    style={place}
                                >
                                    {heading(item)}
                                </div>
                            );
                        const { line } = item;
                        const words = kindWords.words(item.kind);
                        const said = lineWords(line, words, section);
                        const move = everyKind
                            ? t("cues.rows.list.lineKind", {
                                  kind: kindWords.laneName(item.kind),
                                  move: said.move,
                              })
                            : said.move;
                        const tone =
                            line.what && !line.what.isDefault
                                ? kindWords.tone(
                                      item.kind,
                                      line.what,
                                      line.people[0],
                                  )
                                : undefined;
                        // By where it is listed: a ripple's last step is under the ripple
                        const inBlock =
                            block !== undefined &&
                            item.at >= block.from &&
                            item.at < block.to &&
                            line.cueIds.some((id) => block.cueIds.includes(id));
                        const narrows = !line.with && !line.allOfThem;
                        return (
                            <div
                                key={item.key}
                                role="listitem"
                                data-testid={`${testId}-list-line`}
                                data-kind={item.kind}
                                data-layer={line.layer}
                                data-from={line.from}
                                data-inside={item.inside || undefined}
                                data-in-block={inBlock || undefined}
                                className={clsx(
                                    "text-sub border-stroke/50 hover:bg-fg-2 absolute inset-x-0 top-0 flex items-stretch border-b",
                                    inBlock && "bg-accent/10",
                                )}
                                style={place}
                            >
                                <button
                                    type="button"
                                    data-testid={`${testId}-list-line-go`}
                                    aria-label={t("cues.rows.list.line", {
                                        where: where(
                                            line.from,
                                            line.to ?? line.from + 1,
                                        ),
                                        move,
                                        who: said.who,
                                    })}
                                    className={clsx(
                                        "flex min-w-0 flex-1 items-center gap-8 pr-8 text-left outline-hidden focus-visible:underline",
                                        // One of the moves the line above is made of
                                        item.inside ? "pl-24" : "pl-8",
                                    )}
                                    onClick={() => onLine(line)}
                                >
                                    <span className="text-text-subtitle w-[72px] shrink-0 tabular-nums">
                                        {countsOf(item)}
                                    </span>
                                    <span
                                        aria-hidden
                                        className={clsx(
                                            "size-8 shrink-0 rounded-full",
                                            tone
                                                ? LANE_FILL[tone]
                                                : "border-text/40 border",
                                        )}
                                    />
                                    <span
                                        className={clsx(
                                            "min-w-0 truncate",
                                            line.kind !== "move" &&
                                                line.kind !== "change" &&
                                                "font-medium",
                                        )}
                                    >
                                        {move}
                                    </span>
                                </button>
                                {narrows ? (
                                    <button
                                        type="button"
                                        data-testid={`${testId}-list-line-who`}
                                        title={t("cues.rows.list.narrow", {
                                            who: said.who,
                                        })}
                                        className="text-text-subtitle hover:text-accent max-w-[45%] shrink-0 truncate px-8 text-right outline-hidden focus-visible:underline"
                                        onClick={() => onNarrow(line.people)}
                                    >
                                        {said.who}
                                    </button>
                                ) : (
                                    <span
                                        data-testid={`${testId}-list-line-who`}
                                        className="text-text-subtitle flex max-w-[45%] shrink-0 items-center truncate px-8"
                                    >
                                        {said.who}
                                    </span>
                                )}
                            </div>
                        );
                    })}
                </div>
            </div>
            {pinned.headings.length > 0 && top > 0 && (
                <div
                    aria-hidden
                    className="pointer-events-none absolute inset-x-0 top-0 z-[1] overflow-hidden"
                    style={{ height: pinned.headings.length * HEADING }}
                >
                    <div
                        data-testid={`${testId}-list-pinned`}
                        style={{ transform: `translateY(${pinned.y}px)` }}
                    >
                        {pinned.headings.map((item) => (
                            <div key={item.key} style={{ height: HEADING }}>
                                {heading(item)}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </div>
    );
}
