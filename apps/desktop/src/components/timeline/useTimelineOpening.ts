import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
    type RefObject,
} from "react";
import { flushSync } from "react-dom";
import {
    LONGEST_LENGTH_WAIT_MS,
    setTimelineDue,
    useTimelineDueStore,
} from "@/timeline/timelineDue";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { useFieldQualityStore } from "@/field/fieldQuality";
import { useLatestCallback } from "./useLatestCallback";

/** One thing asked of the view before it was drawn: which input (`useOpeningInput`), with what */
interface OpeningInput {
    readonly name: string;
    readonly args: readonly unknown[];
}

/**
 * What was asked of the opening show's view, in order. Kept outside the timeline, so it isn't lost
 * when another timeline takes its place meanwhile (Compact, Tempo, Preview)
 */
let asked: OpeningInput[] = [];

/** Another show opens, or this one is gone: nothing was asked of its view */
export const forgetOpeningInputs = (): void => {
    asked = [];
};

/** The input that says a new timeline took over: its view begins at the show's start */
const REMOUNTED = "remounted";

/** Two presses this close are a double-click */
const DOUBLE_CLICK_MS = 500;

export interface TimelineOpening {
    /** The timeline isn't drawn yet: nothing on it can be seen, pressed, focused or read out */
    readonly waiting: boolean;
    /** The same, read now */
    readonly isWaiting: () => boolean;
    /** What each input does, by its name */
    readonly acts: Map<string, (...args: readonly unknown[]) => void>;
}

/**
 * A show's counts are in before its music's length, which the timeline's scale depends on. Until
 * then (`pending`) the timeline isn't drawn, and nothing on it takes a press, focus or a key.
 *
 * What moves the view (zoom, scroll, Fit, going to a page) is noted instead, and done in order
 * once the length is known, by the very code that does it on a drawn timeline: there is no other
 * scale to work any of it out from. All of it lands before the browser paints the timeline.
 */
export function useTimelineOpening({
    viewportRef,
    pending,
    hasBeats,
    onReady,
}: {
    viewportRef: RefObject<HTMLDivElement | null>;
    pending: boolean;
    hasBeats: boolean;
    /** Scales the view to the show, in the commit that draws it */
    onReady: () => void;
}): TimelineOpening {
    // Only as a show opens: once drawn, a timeline never goes away again
    const [phase, setPhase] = useState<"opening" | "waiting" | "drawn">(
        "opening",
    );
    // While rendering, so a scale that isn't the show's is never painted
    if (phase === "opening" && pending) setPhase("waiting");
    const waiting = phase === "waiting";
    const waitingNow = useRef(false);
    if (waiting) waitingNow.current = true;
    const [acts] = useState<TimelineOpening["acts"]>(() => new Map());
    const ready = useLatestCallback(onReady)!;

    useEffect(() => {
        if (phase === "opening" && !pending && hasBeats) setPhase("drawn");
    }, [hasBeats, pending, phase]);

    useLayoutEffect(() => {
        if (waiting && asked.length > 0) asked.push(remounted);
    }, [waiting]);

    useLayoutEffect(() => {
        if (!waiting || pending || !hasBeats) return;
        ready();
        setPhase("drawn");
        const act = () => {
            waitingNow.current = false;
            const inputs = asked;
            asked = [];
            for (const { name, args } of inputs)
                flushSync(() => acts.get(name)?.(...args));
        };
        if (asked.length === 0) act();
        // Once React has drawn it, in the same task: before the browser paints, or takes any input
        else queueMicrotask(act);
    }, [acts, hasBeats, pending, ready, waiting]);

    useInputBeforeDrawn(viewportRef, waiting);

    const isWaiting = useCallback(() => waitingNow.current, []);
    return useMemo(
        () => ({ waiting, isWaiting, acts }),
        [acts, isWaiting, waiting],
    );
}

/** `pending`, but no longer than until the timeline is due (`useTimelineDueStore`) */
export const usePendingUntilDue = (pending: boolean, hasCounts: boolean) => {
    const due = useTimelineDueStore((s) => s.due);
    // No WebGL, whether the probe or the field's own canvas found out, or moves that can't be read
    const noWebGL = useFieldQualityStore((s) => s.gl?.kind === "none");
    const noMoves = useTimelineResolverStore((s) => s.status === "error");
    const noField = noWebGL || noMoves;
    useEffect(() => {
        if (noField) setTimelineDue();
    }, [noField]);
    useEffect(() => {
        // Also with nothing pending: a show without a field never says it's drawn
        if (!hasCounts || due) return;
        const timeout = setTimeout(setTimelineDue, LONGEST_LENGTH_WAIT_MS);
        return () => clearTimeout(timeout);
    }, [due, hasCounts]);
    return pending && !due;
};

const remounted: OpeningInput = { name: REMOUNTED, args: [] };

/** What a new timeline does about the inputs an earlier one noted before them */
export const useOpeningRemount = (
    opening: TimelineOpening,
    act: () => void,
): void => {
    useOpeningInput(opening, REMOUNTED, act);
};

/**
 * An input that moves the view: `act` at once, or in its turn when the timeline is drawn. With
 * `merge`, an input right after one of the same kind may become one with it.
 */
export function useOpeningInput<Args extends unknown[]>(
    opening: TimelineOpening,
    name: string,
    act: (...args: Args) => void,
    merge?: (before: Args, next: Args) => Args | null,
): (...args: Args) => void {
    const latest = useLatestCallback(act)!;
    const latestMerge = useLatestCallback(merge);
    const { acts, isWaiting } = opening;
    acts.set(name, latest as (...args: readonly unknown[]) => void);
    return useCallback(
        (...args: Args) => {
            if (!isWaiting()) {
                latest(...args);
                return;
            }
            const last = asked.at(-1);
            const merged =
                last?.name === name
                    ? latestMerge?.(last.args as Args, args)
                    : null;
            if (merged) asked[asked.length - 1] = { name, args: merged };
            else asked.push({ name, args });
        },
        [isWaiting, latest, latestMerge, name],
    );
}

/**
 * The pointer over a timeline that isn't drawn. The viewport is `inert`, so what's under the pointer
 * is the section around it. A wheel there still goes to the viewport, whose view it moves. A press
 * there does nothing, also when the timeline is drawn before the button is let go.
 */
const useInputBeforeDrawn = (
    viewportRef: RefObject<HTMLDivElement | null>,
    waiting: boolean,
) => {
    /** When the last press before the timeline was drawn was, and whether one came after it */
    const press = useRef({ at: -Infinity, last: false });
    useEffect(() => {
        const viewport = viewportRef.current;
        const around = viewport?.parentElement;
        if (!viewport || !around || !waiting) return;
        const over = (event: MouseEvent) => {
            const { left, right, top, bottom } =
                viewport.getBoundingClientRect();
            return (
                event.target === around &&
                event.clientX >= left &&
                event.clientX < right &&
                event.clientY >= top &&
                event.clientY < bottom
            );
        };
        const onWheel = (event: WheelEvent) => {
            if (!over(event)) return;
            event.preventDefault();
            viewport.dispatchEvent(new WheelEvent("wheel", event));
        };
        const onPress = (event: PointerEvent) => {
            if (over(event))
                press.current = { at: event.timeStamp, last: true };
        };
        around.addEventListener("wheel", onWheel, { passive: false });
        around.addEventListener("pointerdown", onPress);
        return () => {
            around.removeEventListener("wheel", onWheel);
            around.removeEventListener("pointerdown", onPress);
        };
    }, [viewportRef, waiting]);
    useEffect(() => {
        const around = viewportRef.current?.parentElement;
        if (!around) return;
        // The menu opens as the button is let go (Windows) or after a long press, and a double-click
        // with its second press: the timeline may have been drawn since the press
        const onMenu = (event: MouseEvent) => {
            if (!press.current.last) return;
            event.preventDefault();
            event.stopPropagation();
        };
        const onDoubleClick = (event: MouseEvent) => {
            if (event.timeStamp - press.current.at < DOUBLE_CLICK_MS)
                event.stopPropagation();
        };
        const onLater = () => {
            press.current.last = false;
        };
        around.addEventListener("contextmenu", onMenu, true);
        around.addEventListener("dblclick", onDoubleClick, true);
        // On the way down, before `onPress` says it's on a timeline that isn't drawn
        window.addEventListener("pointerdown", onLater, true);
        window.addEventListener("keydown", onLater, true);
        return () => {
            around.removeEventListener("contextmenu", onMenu, true);
            around.removeEventListener("dblclick", onDoubleClick, true);
            window.removeEventListener("pointerdown", onLater, true);
            window.removeEventListener("keydown", onLater, true);
        };
    }, [viewportRef]);
};
