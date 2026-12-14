/**
 * Record path (2026-11-25; research thread "Research recorded live marcher paths"): select
 * marchers, press Record, and a take plays the count-in (the music before the window, with clicks;
 * a number of counts or measures, `recordCountIn.ts`), then the edit window while you drag on the
 * field. What each dragged marcher walked is saved as its exact path (ADR 0018), smooth or exact
 * (see below); where it is at the window's last count becomes its end spot, or its old end spot
 * when it ends within a step of it. One undo step for the whole take.
 *
 * - The press can be anywhere on the field: the selected marchers move with the pointer from where
 *   they are (relative, so nobody jumps). Letting go leaves them standing there; pressing again
 *   picks them up from there.
 * - A marcher never dragged in the take keeps its path.
 * - Timing comes from the playback clock in counts, so recording at a slower playback speed plays
 *   back at full speed.
 *
 * Record mode (owner, 2026-11-25; docs/timeline/research/record-mode): Record first arms. The
 * field shows the starting form (as the playback cursor, so the playhead and the start flag stay
 * put), the selected marchers are the armed ones, and Space records a take. After a take the
 * field goes back to the start, still armed, for a retake. Done or Escape leaves.
 *
 * What a take records is the edit window, start flag to playhead, the counts a drag edits (UI-10;
 * owner, 2026-12-02), not the move the playhead is in. The timeline wipes red across it on arming
 * and after each take, so where is being recorded is plain.
 *
 * Takes go back to back over the same window, other marchers each time (owner, 2026-12-03): after a
 * take Record mode stays on, the marchers recorded so far keep their new paths drawn, and the bar
 * names who was just recorded, so it's plain the take did something.
 *
 * Smooth or Exact (owner, 2026-12-03; `recordSmooth.ts`): a take is saved smooth by default, its
 * line smoothed and walked at one steady speed, or exact, as dragged. Switching right after a take,
 * until Done, saves that take again the other way.
 */
import { create } from "zustand";
import { toast } from "sonner";
import {
    EXACT_DEFAULT_TOLERANCE,
    TICKS_PER_BEAT,
    type ExactPath,
} from "@openmarch/core";
import { db } from "@/global/database/db";
import tolgee from "@/global/singletons/Tolgee";
import {
    getLivePlaybackPosition,
    playbackStartInfoRef,
} from "@/components/timeline/audio/AudioPlayer";
import type { CountGrid } from "@/timeline/countGrid";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import {
    normalizePlayheadBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { subscribeHistoryChanges } from "@/db-functions/history";
import {
    effectivePlaybackSpeed,
    usePlaybackSpeedStore,
} from "@/stores/PlaybackSpeedStore";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { timelinePositionsSettled } from "@/timeline/timelineCoordinateWrites";
import { stopTimelinePlayback } from "@/timeline/timelineTransport";
import {
    timelineErrorMessage,
    toastTimelineError,
} from "@/timeline/timelineErrorMessages";
import { TimelineWriteError } from "@/db-functions/timelineErrors";
import { moveMarchersInTarget } from "@/db-functions/timelineMoves";
import { setExactPathInTransaction } from "@/db-functions/timelineExactPaths";
import { currentShapeField } from "@/shapes/field/shapeField";
import { translateTimelineText } from "@/timeline/translateTimelineText";
import { rangeWhere } from "@/timeline/timelineRangeWords";
import {
    exactPathFromSamples,
    smoothPathFromSamples,
    type RecordedSample,
} from "./recordedPath";
import { setRecordSmooth, storedRecordSmooth } from "./recordSmooth";
import { countInStartBeat, storedCountIn } from "./recordCountIn";

type XYPoint = { x: number; y: number };

export type RecordPhase = "idle" | "armed" | "countIn" | "recording" | "saving";

interface RecordPathState {
    phase: RecordPhase;
    /** The counts still to come while counting in (… 3, 2, 1) */
    countIn: number;
    /** The count playing while recording (1 is the move's first count) */
    count: number;
    /** How many counts the move has */
    counts: number;
    /** Bumped every frame something drawn changes */
    frame: number;
    /** While in Record mode, where the window is ("Page 2 count 5 to Page 3 count 4") */
    moveLabel: string;
    /** While in Record mode, the window recorded, start flag to playhead (the timeline tints it) */
    range: { start: number; end: number } | null;
    /** Bumped on arming and after each take: the timeline's wipe across the window plays again */
    wipe: number;
    /** In Record mode, every marcher recorded since arming: their new paths stay drawn */
    recorded: readonly number[];
    /** The marchers the last take recorded, named in the bar; null before the first take */
    lastTake: readonly number[] | null;
    /** Bumped when something outside the field is pressed in Record mode: Done flashes */
    nudge: number;
}

export const useRecordPathStore = create<RecordPathState>(() => ({
    phase: "idle",
    countIn: 0,
    count: 0,
    counts: 0,
    frame: 0,
    moveLabel: "",
    range: null,
    wipe: 0,
    recorded: [],
    lastTake: null,
    nudge: 0,
}));

/** A press or key Record mode doesn't take: Done flashes, the way out */
export const flashRecordDone = (): void =>
    useRecordPathStore.setState((s) => ({ nudge: s.nudge + 1 }));

type TakeArgs = {
    countGrid: CountGrid;
    setIsPlaying: (playing: boolean) => void;
};

type MoveRange = { start: number; end: number };

/** Record mode: the window armed, shown at its start, and where the timeline's lines were */
interface Armed extends MoveRange, TakeArgs {
    /** The playhead when armed: the window's end */
    playhead: number;
    startFlag: number;
    unsubscribe: () => void;
}

let armed: Armed | null = null;

/** The window armed in Record mode, start flag to playhead, or null outside it */
export const armedMove = (): Readonly<MoveRange> | null => armed;

/** One take: everything that isn't drawn state */
interface Take {
    start: number;
    end: number;
    ids: readonly number[];
    countGrid: CountGrid;
    setIsPlaying: (playing: boolean) => void;
    /** Where each marcher is now, as shown */
    at: Map<number, XYPoint>;
    /** The samples of each marcher dragged at least once */
    samples: Map<number, RecordedSample[]>;
    /** Held: where the pointer and each marcher were when it went down, and where it is */
    grab: {
        from: XYPoint;
        pointer: XYPoint;
        at: Map<number, XYPoint>;
        /** Pressed during the count-in: the drag starts from wherever the pointer is on count 1 */
        early: boolean;
    } | null;
    /** Marchers let go of: they stand where they were left */
    left: Map<number, XYPoint>;
    /** Playback has started (the clock has reached the move) */
    started: boolean;
    timers: number[];
    frame: number | null;
    audio: AudioContext | null;
    /** The count-in's last count shown (and clicked), so each clicks once */
    countInShown: number;
    /** Playback was started for the take (after any silent count-in) */
    rolling: boolean;
}

let take: Take | null = null;

/** The last take saved in this Record mode: switching Smooth / Exact saves it again */
let lastSaved: Take | null = null;

const t = (key: string, fallback: string, params?: Record<string, unknown>) =>
    tolgee.t(key, fallback, params as never);

/** Whether a take is counting in or recording (the field mode is on) */
export const isRecordingPath = (): boolean => {
    const { phase } = useRecordPathStore.getState();
    return phase === "countIn" || phase === "recording";
};

/**
 * Record (Alt+Shift+R, and the Paths tab's Record button): arms Record mode, records a take
 * while armed, or ends a take and keeps it
 */
export async function toggleRecordPath(args: TakeArgs): Promise<void> {
    const { phase } = useRecordPathStore.getState();
    if (phase === "countIn" || phase === "recording") {
        await finishTake(true);
        return;
    }
    if (phase === "armed") {
        await recordTake();
        return;
    }
    if (phase !== "idle") return;
    await arm(args);
}

/** Escape while recording: the take is thrown away, nothing is written, still armed */
export function discardRecordPath(): void {
    if (isRecordingPath()) void finishTake(false);
}

/** Done, or Escape while armed: leaves Record mode, and the field shows the playhead again */
export function leaveRecordMode(): void {
    const current = armed;
    if (!current) return;
    armed = null;
    lastSaved = null;
    current.unsubscribe();
    if (useRecordPathStore.getState().phase === "armed")
        useRecordPathStore.setState({
            phase: "idle",
            moveLabel: "",
            range: null,
            recorded: [],
            lastTake: null,
        });
    useTimelineSelectionStore.getState().clearCursor();
}

/** The edit window, start flag to playhead, when marchers are selected; else null (with a toast why) */
function windowFor(ids: readonly number[]): MoveRange | null {
    if (ids.length === 0) {
        toast.info(
            t(
                "pathways.record.selectFirst",
                "Select the marchers to record first",
            ),
        );
        return null;
    }
    const { selection } = useTimelineSelectionStore.getState();
    if (selection.kind !== "range" || selection.end <= selection.start) {
        toast.info(
            t(
                "pathways.record.noWindow",
                "Nothing to record yet: put the playhead after the start flag. A take records from the start flag to the playhead.",
            ),
        );
        return null;
    }
    return { start: selection.start, end: selection.end };
}

/** Where `range` is, in pages and counts ("Page 2, counts 1–8"), or "" where it has no page */
function rangeLabel(range: MoveRange): string {
    const where = rangeWhere(
        range,
        useTimelineSelectionStore.getState().pageBoxes,
    );
    return where ? translateTimelineText(where.where) : "";
}

const selectedIds = (): number[] => [
    ...(activeFieldEditor()?.selected() ?? []),
];

/** Arms Record mode on the edit window: the field shows its start, the timeline wipes across it */
async function arm(args: TakeArgs): Promise<void> {
    const selection = useTimelineSelectionStore.getState();
    if (selection.playback) stopTimelinePlayback(args.setIsPlaying);
    await timelinePositionsSettled();
    const { playheadBeat, startBeat } = useTimelineSelectionStore.getState();
    const range = windowFor(selectedIds());
    if (!range || armed || useRecordPathStore.getState().phase !== "idle")
        return;
    armed = {
        ...range,
        ...args,
        playhead: playheadBeat,
        startFlag: startBeat,
        unsubscribe: () => {},
    };
    useRecordPathStore.setState((s) => ({
        phase: "armed",
        counts: Math.round(range.end - range.start),
        moveLabel: rangeLabel(range),
        range,
        wipe: s.wipe + 1,
        recorded: [],
        lastTake: null,
    }));
    useTimelineSelectionStore.getState().cue(range.start);
    const current = armed;
    // Where the cursor lands for the window's start: the store rounds it (the show's first count,
    // beat 1, is the top, beat 0), and comparing with the unrounded beat would cue forever
    const shownStart = normalizePlayheadBeat(current.start);
    // An undo or redo between takes (anything this mode didn't write) makes the last take stale:
    // its paths may be gone, so it's no longer named, drawn as recorded, or saved again
    const offHistory = subscribeHistoryChanges(() => {
        if (armed !== current) return;
        if (useRecordPathStore.getState().phase !== "armed") return;
        lastSaved = null;
        useRecordPathStore.setState({ recorded: [], lastTake: null });
    });
    const offSelection = useTimelineSelectionStore.subscribe((s) => {
        if (armed !== current) return;
        if (useRecordPathStore.getState().phase !== "armed") return;
        // Going somewhere else on the timeline leaves Record mode
        if (
            s.playheadBeat !== current.playhead ||
            s.startBeat !== current.startFlag
        ) {
            leaveRecordMode();
            return;
        }
        // Saving a take (or anything else) put the cursor back on the playhead: show the start
        if (s.playback === null && s.cursorBeat !== shownStart)
            s.cue(current.start);
    });
    current.unsubscribe = () => {
        offHistory();
        offSelection();
    };
}

/**
 * Play in Record mode (Shift+Space): the window plays once with the music, so a take can be seen
 * and heard in time, then the field rests at its start again. Pressed while it plays, it stops.
 * Never automatic (owner, 2026-12-03).
 */
export function playRecordWindow(): void {
    const current = armed;
    if (!current || useRecordPathStore.getState().phase !== "armed") return;
    const state = useTimelineSelectionStore.getState();
    if (state.playback) {
        stopTimelinePlayback(current.setIsPlaying);
        return;
    }
    state.cue(current.start);
    state.setPlayback({
        kind: "preview",
        from: current.start,
        to: current.end,
        once: true,
    });
    current.setIsPlaying(true);
}

/** Space or Record while armed: a take of the armed marchers (the selection) over the window */
async function recordTake(): Promise<void> {
    const current = armed;
    if (!current) return;
    // A take starts from its count-in, not from wherever a playback had got to
    if (useTimelineSelectionStore.getState().playback)
        stopTimelinePlayback(current.setIsPlaying);
    const ids = selectedIds();
    if (ids.length === 0) {
        windowFor(ids);
        return;
    }
    if (useRecordPathStore.getState().phase !== "armed") return;
    startTake(ids, current, current);
}

function startTake(
    ids: readonly number[],
    move: MoveRange,
    { countGrid, setIsPlaying }: TakeArgs,
): void {
    const resolver = useTimelineResolverStore.getState().resolver;
    if (!resolver) return;
    const at = new Map<number, XYPoint>();
    for (const id of ids) {
        const [x, y] = resolver.positionAt(id, move.start);
        at.set(id, { x, y });
    }
    take = {
        start: move.start,
        end: move.end,
        ids,
        countGrid,
        setIsPlaying,
        at,
        samples: new Map(),
        grab: null,
        left: new Map(),
        started: false,
        timers: [],
        frame: null,
        audio: null,
        countInShown: 0,
        rolling: false,
    };
    useTimelineSelectionStore.getState().cue(move.start);
    countIn(take);
}

/**
 * The count-in, then the move: playback starts the count-in's length before the move, so the
 * music leads in, and clicks each count over it. Counts before the show's first count have no
 * music: they click alone, at its first count's tempo, before playback starts at the top.
 */
function countIn(current: Take): void {
    const grid = current.countGrid;
    const speed = effectivePlaybackSpeed(usePlaybackSpeedStore.getState()) || 1;
    const from = countInStartBeat(grid, current.start, storedCountIn());
    const musicFrom = Math.max(from, 0);
    const silent = Math.ceil(musicFrom - from - 1e-6);
    const beatSeconds = grid.durationAt(0) / speed;
    try {
        current.audio = new AudioContext();
    } catch {
        current.audio = null;
    }
    const total = Math.ceil(current.start - from - 1e-6);
    useRecordPathStore.setState({
        phase: total > 0 ? "countIn" : "recording",
        countIn: total,
        count: total > 0 ? 0 : 1,
        counts: Math.round(current.end - current.start),
    });
    for (let i = 0; i < silent; i++) {
        current.timers.push(
            window.setTimeout(
                countInBeat,
                i * beatSeconds * 1000,
                current,
                total - i,
                i === 0,
            ),
        );
    }
    current.timers.push(
        window.setTimeout(
            () => {
                if (take !== current) return;
                const state = useTimelineSelectionStore.getState();
                state.cue(musicFrom);
                state.setPlayback({
                    kind: "preview",
                    from: musicFrom,
                    to: current.end,
                    once: true,
                });
                current.setIsPlaying(true);
                current.rolling = true;
                current.frame = requestAnimationFrame(() => sample(current));
            },
            silent * beatSeconds * 1000,
        ),
    );
}

/** A count of the count-in: `left` counts to go, this one included */
function countInBeat(current: Take, left: number, accent: boolean): void {
    if (take !== current || left === current.countInShown) return;
    current.countInShown = left;
    click(current.audio, accent);
    useRecordPathStore.setState({ countIn: left });
}

function click(audio: AudioContext | null, accent: boolean): void {
    if (!audio) return;
    const now = audio.currentTime;
    const osc = audio.createOscillator();
    const gain = audio.createGain();
    osc.frequency.value = accent ? 1600 : 1000;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.5 : 0.3, now + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
    osc.connect(gain).connect(audio.destination);
    osc.start(now);
    osc.stop(now + 0.06);
}

/** One frame of the take: where each marcher is at the playing count, kept as a sample */
function sample(current: Take): void {
    if (take !== current) return;
    current.frame = null;
    const playing = useTimelineSelectionStore.getState().playback !== null;
    if (playbackStartInfoRef.current && playing) {
        const beat = current.countGrid.beatAtTime(getLivePlaybackPosition());
        if (!current.started && beat < current.start - 0.01) {
            // The count-in, with the music: a click on each count
            const left = Math.ceil(current.start - beat - 1e-6);
            const whole = Math.floor(beat + 1e-6);
            countInBeat(
                current,
                left,
                current.countInShown === 0 ||
                    (current.countGrid.measured &&
                        current.countGrid.isDownbeat(whole)),
            );
        }
        if (!current.started && beat >= current.start - 0.01) {
            current.started = true;
            useRecordPathStore.setState({ phase: "recording", count: 1 });
            if (current.grab?.early)
                current.grab = {
                    ...current.grab,
                    from: current.grab.pointer,
                    at: new Map(current.at),
                    early: false,
                };
        }
        if (current.started) {
            const b = Math.min(Math.max(beat, current.start), current.end);
            record(current, b);
            useRecordPathStore.setState((s) => ({
                count: Math.min(s.counts, Math.floor(b - current.start) + 1),
                frame: s.frame + 1,
            }));
            if (beat >= current.end) {
                void finishTake(true);
                return;
            }
        }
    } else if (current.started) {
        // Stopped (Space, Stop): keep what was recorded
        void finishTake(true);
        return;
    } else if (current.rolling && !playing) {
        // Stopped during the count-in: nothing was recorded
        void finishTake(false);
        return;
    }
    current.frame = requestAnimationFrame(() => sample(current));
}

function record(current: Take, beat: number): void {
    const resolver = useTimelineResolverStore.getState().resolver;
    const tick = (beat - current.start) * TICKS_PER_BEAT;
    for (const id of current.ids) {
        let p: XYPoint | undefined;
        if (current.grab) {
            const from = current.grab.at.get(id)!;
            p = {
                x: from.x + current.grab.pointer.x - current.grab.from.x,
                y: from.y + current.grab.pointer.y - current.grab.from.y,
            };
        } else p = current.left.get(id);
        if (!p && resolver) {
            const [x, y] = resolver.positionAt(id, beat);
            p = { x, y };
        }
        if (!p) continue;
        current.at.set(id, p);
        if (current.grab || current.left.has(id)) {
            let list = current.samples.get(id);
            if (!list) {
                // From the move's start to here, the walk it had (it was picked up mid-move)
                list = earlierWalk(current, id, beat);
                current.samples.set(id, list);
            }
            list.push({ tick, x: p.x, y: p.y });
        }
    }
}

/** A marcher first picked up at `beat`: its walk until then, a sample every 1/30 count */
function earlierWalk(
    current: Take,
    id: number,
    beat: number,
): RecordedSample[] {
    const resolver = useTimelineResolverStore.getState().resolver;
    const out: RecordedSample[] = [];
    if (!resolver) return out;
    for (let b = current.start; b < beat; b += 1 / 30) {
        const [x, y] = resolver.positionAt(id, b);
        out.push({ tick: (b - current.start) * TICKS_PER_BEAT, x, y });
    }
    return out;
}

/** The field mode's press: the selected marchers move with the pointer from where they are */
export function recordPress(pointer: XYPoint): void {
    if (!take) return;
    take.grab = {
        from: pointer,
        pointer,
        at: new Map(take.at),
        early: !take.started,
    };
}

export function recordMove(pointer: XYPoint): void {
    if (take?.grab) take.grab.pointer = pointer;
}

export function recordRelease(): void {
    if (!take?.grab) return;
    if (take.started)
        for (const id of take.ids) {
            const p = take.at.get(id);
            if (p) take.left.set(id, p);
        }
    take.grab = null;
}

/** What the field draws while recording: the dragged marchers where they are, and their trails */
export function recordDrawing(): {
    ids: number[];
    spots: XYPoint[];
    trails: XYPoint[][];
} | null {
    const current = take;
    if (!current) return null;
    const ids = [...current.samples.keys()];
    return {
        ids,
        spots: ids.map((id) => current.at.get(id)!),
        trails: ids.map((id) =>
            current.samples.get(id)!.map((s) => ({ x: s.x, y: s.y })),
        ),
    };
}

// eslint-disable-next-line max-lines-per-function
async function finishTake(keep: boolean): Promise<void> {
    const current = take;
    if (!current) return;
    take = null;
    current.timers.forEach((id) => window.clearTimeout(id));
    if (current.frame !== null) cancelAnimationFrame(current.frame);
    void current.audio?.close();
    if (useTimelineSelectionStore.getState().playback)
        stopTimelinePlayback(current.setIsPlaying);
    // Back to Record mode, at the start (the selection store's watcher shows it once stopped)
    const after: RecordPhase = armed ? "armed" : "idle";
    if (!keep || current.samples.size === 0) {
        // Nobody dragged: it was a playback (only what you drag changes)
        useRecordPathStore.setState({ phase: after, countIn: 0, count: 0 });
        return;
    }
    useRecordPathStore.setState({ phase: "saving" });
    try {
        const saved = await saveTake(current, storedRecordSmooth());
        if (armed && saved.length > 0) lastSaved = current;
        if (armed && saved.length > 0)
            useRecordPathStore.setState((s) => ({
                lastTake: saved,
                recorded: [
                    ...s.recorded.filter((id) => !saved.includes(id)),
                    ...saved,
                ],
            }));
    } catch (error) {
        toastTimelineError(
            error,
            t("pathways.record.saveFailed", "Couldn't save the recorded path"),
        );
    } finally {
        useRecordPathStore.setState({
            phase: armed ? "armed" : "idle",
            countIn: 0,
            count: 0,
        });
        const state = useTimelineSelectionStore.getState();
        if (armed && state.playback === null) state.cue(armed.start);
        if (armed) useRecordPathStore.setState((s) => ({ wipe: s.wipe + 1 }));
    }
}

/**
 * Smooth or Exact on the Record bar: kept for the next takes, and the last take, right after it
 * (until Done), saved again the new way
 */
export async function setTakeSmooth(smooth: boolean): Promise<void> {
    setRecordSmooth(smooth);
    const current = lastSaved;
    if (!armed || !current || useRecordPathStore.getState().phase !== "armed")
        return;
    useRecordPathStore.setState({ phase: "saving" });
    try {
        await saveTake(current, smooth);
    } catch (error) {
        toastTimelineError(
            error,
            t("pathways.record.saveFailed", "Couldn't save the recorded path"),
        );
    } finally {
        useRecordPathStore.setState({ phase: armed ? "armed" : "idle" });
        const state = useTimelineSelectionStore.getState();
        if (armed && state.playback === null) state.cue(armed.start);
    }
}

/** Saves a take's paths, smooth or exact; the marchers whose paths were written */
async function saveTake(current: Take, smooth: boolean): Promise<number[]> {
    const resolver = useTimelineResolverStore.getState().resolver;
    const step = currentShapeField()?.fieldProperties.pixelsPerStep ?? 11.25;
    const ticks = Math.round((current.end - current.start) * TICKS_PER_BEAT);
    const tolerance = EXACT_DEFAULT_TOLERANCE * (step / 11.25);
    const paths: { marcherId: number; path: ExactPath }[] = [];
    const moves: { marcherId: number; x: number; y: number }[] = [];
    for (const [marcherId, samples] of current.samples) {
        const last = samples[samples.length - 1];
        if (!last) continue;
        // Where it ended is its new end spot, or its old one when that's within a step
        let end = { x: last.x, y: last.y };
        if (resolver) {
            const [ox, oy] = resolver.positionAt(marcherId, current.end);
            if (Math.hypot(ox - end.x, oy - end.y) <= step)
                end = { x: ox, y: oy };
        }
        const taken = [...samples, { tick: ticks, ...end }];
        const path = smooth
            ? smoothPathFromSamples(taken, ticks, step)
            : exactPathFromSamples(taken, ticks, tolerance);
        if (!path) continue;
        paths.push({ marcherId, path });
        moves.push({ marcherId, ...end });
    }
    if (paths.length === 0) return [];
    const saved: number[] = [];
    const skipped = new Map<number, string>();
    // The window's move, made or joined as a drag over it would (passing any flags inside)
    await moveMarchersInTarget({
        db,
        target: { kind: "range", start: current.start, end: current.end },
        moves,
        afterWrite: async (tx, timelineId, marcherIds) => {
            if (timelineId === null) return false;
            let wrote = false;
            for (const { marcherId, path } of paths) {
                if (!marcherIds.includes(marcherId)) continue;
                // One marcher who can't walk a recorded path here (a hold that ends it early,
                // a follow move) keeps its old way there; the others' takes still save
                const refused = await exactPathRefusal(() =>
                    setExactPathInTransaction({
                        tx,
                        timelineId,
                        marcherId,
                        path,
                    }),
                );
                if (refused !== null) {
                    skipped.set(marcherId, refused);
                    continue;
                }
                if (!saved.includes(marcherId)) saved.push(marcherId);
                wrote = true;
            }
            return wrote;
        },
    });
    for (const [marcherId, reason] of skipped)
        if (!saved.includes(marcherId))
            toast.info(
                t("pathways.record.skipped", "Not recorded: {reason}", {
                    reason,
                }),
                { id: `record-skipped-${marcherId}` },
            );
    return saved;
}

/**
 * Runs a write that may refuse (a `TimelineWriteError` with text, thrown before it writes): its
 * reason, or null when it wrote. Anything else is thrown on, failing the take's save.
 */
async function exactPathRefusal(
    write: () => Promise<unknown>,
): Promise<string | null> {
    try {
        await write();
        return null;
    } catch (error) {
        // A refusal for the user (it carries its text) is checked before anything is written
        if (error instanceof TimelineWriteError && error.text)
            return timelineErrorMessage(error);
        throw error;
    }
}
