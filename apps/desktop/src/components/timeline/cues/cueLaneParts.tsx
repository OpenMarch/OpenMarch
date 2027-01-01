/**
 * What the cue lanes share (fork #992, #993): their sizes, a finger's long press for a cue's
 * menu, and the width of a row's pinned name.
 */
import {
    useLayoutEffect,
    useRef,
    useState,
    type MouseEvent as ReactMouseEvent,
    type PointerEvent as ReactPointerEvent,
} from "react";
import type { LanePiece } from "@/cues/equipmentLane";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";

export const HEADER = 20;
export const ROW = 20;

/**
 * A button in a lane's header. On touch it is wider to tap than it looks, but no taller than the
 * header: the bars in the rows right above and below it need their own taps.
 */
export const LANE_HEADER_BUTTON_CLASS =
    "hover:text-text touch:before:absolute touch:before:-inset-x-14 touch:before:-inset-y-2 touch:before:content-[''] relative flex size-16 items-center justify-center rounded-full";
export const SUMMARY = 24;
export const EMPTY = 22;
export const PAD = 4;
/** A mouse press on a cue moves this far before it drags, as a move's clip does */
export const DRAG_SLOP_PX = 3;

/**
 * Calls `cancel` when the show starts playing: nothing drags in the lanes while it does, and a
 * drag under way would still write on its release. Call what it returns when the drag ends.
 */
export const onPlaybackStart = (cancel: () => void): (() => void) =>
    useIsPlayingStore.subscribe((now, before) => {
        if (now.isPlaying && !before.isPlaying) cancel();
    });

/** How long a finger holds still on a cue to open its menu. */
const LONG_PRESS_MS = 500;
/** How far a finger may drift during a long press. */
const LONG_PRESS_SLOP = 10;

/**
 * A finger held still on a cue (a bar or a mark) opens its menu, as a right-click does. `start`
 * goes in the press handler, the rest on the element.
 */
export function useLongPressMenu(
    onMenu: (clientX: number, clientY: number) => void,
) {
    const press = useRef<{
        x: number;
        y: number;
        timer: ReturnType<typeof setTimeout>;
    } | null>(null);
    const end = () => {
        if (press.current) clearTimeout(press.current.timer);
        press.current = null;
    };
    return {
        start: (e: ReactPointerEvent<HTMLElement>) => {
            if (e.pointerType === "mouse") return;
            const { clientX, clientY } = e;
            end();
            press.current = {
                x: clientX,
                y: clientY,
                timer: setTimeout(() => {
                    press.current = null;
                    onMenu(clientX, clientY);
                }, LONG_PRESS_MS),
            };
        },
        handlers: {
            onPointerMove: (e: ReactPointerEvent<HTMLElement>) => {
                const p = press.current;
                if (
                    p &&
                    Math.hypot(e.clientX - p.x, e.clientY - p.y) >
                        LONG_PRESS_SLOP
                )
                    end();
            },
            onPointerUp: end,
            onPointerCancel: end,
            onContextMenu: (e: ReactMouseEvent<HTMLElement>) => {
                e.preventDefault();
                e.stopPropagation();
                end();
                onMenu(e.clientX, e.clientY);
            },
        },
    };
}

/**
 * Why a Position cue's bar doesn't play whole here, and what to do about it: no time to prepare,
 * too short for one turn, nobody in it holds what it needs, or (a Lower body cue) they march all
 * through it. Null for a bar that plays. The bar's tooltip and its menu both say it: a finger has no tooltip.
 */
export function pieceProblem(
    piece: Pick<LanePiece, "prep" | "short" | "unfit" | "marching">,
    t: (key: string, params?: Record<string, number>) => string,
): string | null {
    if (piece.marching) return t("cues.lane.marching");
    if (piece.prep === 0.5) return t("cues.lane.noPrepHalf");
    if (piece.prep === 0.75) return t("cues.lane.noPrepThreeQuarters");
    if (piece.prep !== undefined)
        return t("cues.lane.noPrep", { count: piece.prep });
    if (piece.short !== undefined)
        return t("cues.lane.tooShortHere", { count: piece.short });
    return piece.unfit ? t("cues.lane.unfit") : null;
}

/** The room between a row's pinned name and a bar's own name, in px */
export const ROW_NAME_GAP = 4;

/**
 * A row's name is pinned at the lane's left edge, over the start of whatever bar is there (fork
 * #985). Its width, kept current, so a bar can pin its own name just past it: a cue at the show's
 * start, or one scrolled past, still shows its whole name. 0 where nothing measures (jsdom).
 */
export function useRowNameWidth<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(0);
    useLayoutEffect(() => {
        const element = ref.current;
        if (!element) return;
        setWidth(element.offsetWidth);
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() =>
            setWidth(element.offsetWidth),
        );
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return { ref, width };
}

/** About how wide a character of a bar's name is, in px (the lanes' micro text) */
const NAME_CHAR_PX = 5;
/** A bar's padding at both ends together, in px */
const NAME_PADDING_PX = 8;

/** A bar's padding at both ends together where its name is cut to fit (`barName`'s "cut"), in px */
export const CUT_NAME_PADDING_PX = 4;
/** The fewest characters of a name worth showing: under that the bar is bare */
const LEAST_NAME_CHARS = 2;

/**
 * The name a bar `width` px wide shows: its name, or its short form (a value's abbreviation, "R
 * flat" for "Right flat") when the name wouldn't fit and there is one. By a count of characters,
 * not a measurement: a narrow bar gets the short form a little early rather than "Ri…". A bar
 * showing the short form says its whole name in its tooltip. `narrow` (the Position lane) says
 * what a bar too narrow even for the shortest of them shows, the tooltip having the name either
 * way: `"bare"` no name at all, not "Fla…" (a catch piece); `"cut"` the first characters of the
 * short form that fit, with less padding, and no name under two of them (a cue's pill).
 */
export function barName(
    name: string,
    short: string | undefined,
    width: number,
    narrow: false | "bare" | "cut" = false,
): string {
    const fits = (text: string) =>
        text.length * NAME_CHAR_PX + NAME_PADDING_PX <= width;
    if (fits(name)) return name;
    const shortest =
        short !== undefined && short.length < name.length ? short : name;
    if (!narrow || fits(shortest)) return shortest;
    if (narrow === "bare") return "";
    const room = Math.floor((width - CUT_NAME_PADDING_PX) / NAME_CHAR_PX);
    return room < LEAST_NAME_CHARS ? "" : shortest.slice(0, room).trimEnd();
}

/** A wide character of a bar's name, in px: "Drop" and "Carry" are wider than `NAME_CHAR_PX` says */
const WIDE_NAME_CHAR_PX = 6;

/**
 * Whether `text` may not fit a bar `width` px wide with a bar's usual padding: the bar then has
 * half of it, so the whole word shows. `barName` picks words by an average character; this is for
 * the ones wider than that.
 */
export const isTightName = (text: string, width: number): boolean =>
    text !== "" && text.length * WIDE_NAME_CHAR_PX + NAME_PADDING_PX > width;
