/**
 * TEMPORARY (see ../README.md). The guard move scrub page: one performer
 * plays a guard move, a position or a change of position at any length and
 * tempo, scrubbed by half or quarter counts, from the front and the side.
 *
 * It goes through the window's own path: `useMarcherAssets` and
 * `useMarcherBodies` load and bake (the Feet clips, and the Horn/Equipment
 * rows `hornRowsOf` names for the event), `hornPlay` turns the event into
 * what the channel plays, and `MarcherBodies` composes and draws the body,
 * the piece and the silk. Only the stage around the performer is the
 * page's own (`stage.ts`).
 *
 * The query string holds the whole state (`scrubState.ts`). `sheet.mjs`
 * drives the page through `window.scrub`.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    Button,
    Input,
    SegmentedTextSwitch,
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectTriggerButton,
    Slider,
} from "@openmarch/ui";
import {
    CaretLeftIcon,
    CaretRightIcon,
    PauseIcon,
    PlayIcon,
} from "@phosphor-icons/react";
import {
    isHoldState,
    type GuardFamilyId,
    type HoldRef,
} from "@/view3d/core/guard";
import { MAX_TOSS } from "@/view3d/core/guard/arc";
import { SKIN_TONES, sectionUniform } from "@/view3d/core/marchers/looks";
import {
    hornPlay,
    silkInPlaneAt,
    hornRowsOf,
} from "@/view3d/window/performers/marchers/hornRows";
import type {
    MarcherBodies,
    MarcherSlotLook,
} from "@/view3d/window/performers/marchers/marcherBodies";
import {
    useMarcherAssets,
    useMarcherBodies,
} from "@/view3d/window/performers/marchers/useMarcherBodies";
import {
    bodyOfLegs,
    legPoseAt,
    legRowsOf,
} from "@/view3d/core/marchers/lowerBody";
import { bodyWorkPlay } from "@/view3d/window/performers/marchers/bodyWorkClip";
import { hornEventAt } from "@/view3d/core/marchers/hornChannel";
import {
    BASE_COUNT,
    FEET_ROW,
    FT,
    LEGS,
    PIECES,
    STANDS,
    STEP_M,
    eventAt,
    framingOf,
    movesOf,
    naturalLength,
    parseState,
    planOf,
    positionsOf,
    scrubTurns,
    stateSearch,
    type Feet,
    type Legs,
    type ScrubPlan,
    type ScrubState,
    type View,
    type Zoom,
} from "./scrubState";
import {
    ScrubStage,
    type ShotView,
    type StageFrame,
    type StageView,
} from "./stage";

/** What `sheet.mjs` reads and asks of the page. */
export interface ScrubApi {
    /** The performer is baked for the state in the query string. */
    ready: boolean;
    info(): {
        kind: ScrubPlan["kind"];
        start: number;
        end: number;
        rows: string[];
        peakFt: number | null;
        nudge: number;
        /** A toss's number, the counts it is in the air, the count it is caught on, its number's height by the table and what is unreal about its time. */
        turns: number | null;
        length: number | null;
        natural: number | null;
        catchAt: number | null;
        tablePeakFt: number | null;
        warning: string | null;
    };
    /** One view at count `t` as a PNG data URL, and what the sampler says of that count. */
    shot(
        t: number,
        view: ShotView,
        width: number,
        height: number,
    ): { url: string; note: string };
}
declare global {
    interface Window {
        scrub?: ScrubApi;
    }
}

/** The one height class and body the page draws: the average. */
const HEIGHT_CLASSES = [1] as const;
const LEGS_LABEL: Record<Legs, string> = {
    neutral: "Standing",
    position: "Dance position",
    plie: "Plié",
    kneel: "Kneel",
    lunge: "Lunge",
    barLunge: "Bar lunge",
    rondDeJambe: "Rond de jambe",
};
const MODEL = {
    flag: "flag6",
    rifle: "rifle",
    sabre: "sabre",
    swingFlag: "swingFlag",
    doubleSwingFlag: "doubleSwingFlag",
} as const;
const PIECE_LABEL: Record<GuardFamilyId, string> = {
    flag: "Flag",
    rifle: "Rifle",
    sabre: "Sabre",
    swingFlag: "Swing flag",
    doubleSwingFlag: "Double swing flags",
};
const FEET_OPTIONS: { value: Feet; label: string }[] = [
    { value: "stand", label: "Stand" },
    { value: "inPlace", label: "Mark time" },
    { value: "forward", label: "March forward" },
];
const VIEW_OPTIONS: { value: View; label: string }[] = [
    { value: "both", label: "Both" },
    { value: "front", label: "Front" },
    { value: "side", label: "Side" },
];
const ZOOM_OPTIONS: { value: Zoom; label: string }[] = [
    { value: "fit", label: "Whole move" },
    { value: "close", label: "Hands" },
];
const STEP_OPTIONS = [
    { value: "0.5", label: "Half counts" },
    { value: "0.25", label: "Quarter counts" },
];

/** A position's name in a picker: the horn states are the piece's default holds. */
const positionLabel = (ref: HoldRef) =>
    isHoldState(ref) ? `${ref} (default hold)` : ref;

/** The "Position after" picker's choice for the position underneath: no `to`. */
const SAME = "same";
/** The "Then again" picker's choice for one move: no `again`. */
const ONCE = "once";
/** Counts after the first move ends that the page can start it again. */
const AGAIN_OPTIONS = [0, 0.5, 1, 2];
/** A count as the readout says it: whole, or to two places. */
const counts = (n: number) =>
    String(Math.round(n * 100) / 100) + (n === 1 ? " count" : " counts");

/** What the readout says of a toss: its number, its length, the count it is caught on and how high it peaks. */
function tossLine(plan: ScrubPlan): string {
    const toss = plan.toss;
    if (!toss) return "";
    return (
        `a ${toss.turns} · ${counts(toss.length)} (natural: ${toss.natural}) · ` +
        `caught on count ${toss.catchAt} · peak ${(toss.peak / FT).toFixed(1)} ft`
    );
}

/** What the sampler says of count `t`, for a readout or a sheet's label. */
function noteAt(plan: ScrubPlan, t: number): string {
    const s = plan.sample(t);
    if (!s) return "";
    if (s.inAir) return "in the air";
    const hands = [s.on.right && "right", s.on.left && "left"].filter(Boolean);
    return hands.length === 2
        ? "both hands on"
        : hands.length === 1
          ? `${hands[0]} hand on`
          : "no hand on";
}

/** The stage's frame at count `t` of `plan`. */
function frameAt(plan: ScrubPlan, s: ScrubState, t: number): StageFrame {
    const count = BASE_COUNT + t;
    const forward = s.feet === "forward";
    const [bottom, top] = framingOf(plan, s.zoom);
    return {
        count,
        z: forward ? (t - plan.start) * STEP_M : 0,
        bottom,
        top,
        peak: plan.peak,
        seconds: (count * 60) / s.bpm,
        speed: forward ? (STEP_M * s.bpm) / 60 : 0,
        secondsPerCount: 60 / s.bpm,
    };
}

/** What the Horn/Equipment channel plays at count `at` of `plan`, as `MarcherMotion` sets it from a show's events. */
const playOf = (plan: ScrubPlan, bodies: MarcherBodies, at: number) =>
    hornPlay(eventAt(plan, at), plan.piece, bodies.bake.rows, BASE_COUNT + at);

/** What the Feet play at count `at`: the clip chosen, and standing still, what the plan has the legs do. */
const feetOf = (
    plan: ScrubPlan,
    bodies: MarcherBodies,
    feet: Feet,
    at: number,
) => {
    const pose =
        plan.legs && legPoseAt(plan.legs, STANDS, 0, BASE_COUNT + at, 0);
    const { rows } = bodies.bake;
    const row = pose && rows[pose.row];
    return row ? bodyWorkPlay(row, pose.at) : { row: rows[FEET_ROW[feet]] };
};

const viewsOf = (view: View): StageView[] =>
    view === "both" ? ["front", "side"] : [view];

function Field({
    label,
    children,
}: {
    label: string;
    children: React.ReactNode;
}) {
    return (
        <label className="text-sub text-text-subtitle flex flex-col gap-4">
            {label}
            {children}
        </label>
    );
}

/** A whole or decimal number that keeps what is typed until it parses. */
function NumberField({
    label,
    value,
    min,
    max,
    step,
    onChange,
}: {
    label: string;
    value: number;
    min: number;
    max?: number;
    step: number;
    onChange: (v: number) => void;
}) {
    const [text, setText] = useState(String(value));
    useEffect(() => setText(String(value)), [value]);
    return (
        <Field label={label}>
            <Input
                type="number"
                min={min}
                max={max}
                onBlur={() => setText(String(value))}
                step={step}
                value={text}
                className="w-full"
                onChange={(e) => {
                    setText(e.target.value);
                    const n = Number(e.target.value);
                    if (e.target.value !== "" && n >= min) onChange(n);
                }}
            />
        </Field>
    );
}

export function ScrubPage() {
    const [state, setState] = useState(() =>
        parseState(window.location.search),
    );
    const [playing, setPlaying] = useState(false);
    const set = useCallback(
        (patch: Partial<ScrubState>) =>
            setState((s) => {
                const next = { ...s, ...patch };
                if (patch.move !== undefined || patch.turns !== undefined)
                    next.turns = scrubTurns(next.piece, next.move, next.turns);
                return next;
            }),
        [],
    );

    // everything but the count: scrubbing doesn't plan or bake again
    const {
        piece,
        move,
        from,
        to,
        length,
        turns,
        again,
        then,
        bpm,
        feet,
        legs,
        legsSet,
        legsAt,
        view,
        step,
        zoom,
        t,
    } = state;
    const plan = useMemo(
        () =>
            planOf({
                piece,
                move,
                from,
                to,
                length,
                turns,
                again,
                then,
                bpm,
                feet,
                legs,
                legsSet,
                legsAt,
            }),
        [
            piece,
            move,
            from,
            to,
            length,
            turns,
            again,
            then,
            bpm,
            feet,
            legs,
            legsSet,
            legsAt,
        ],
    );
    const clips = useMemo(
        () => [
            ...Object.values(FEET_ROW),
            ...(plan.legs ? legRowsOf(plan.legs) : []),
        ],
        [plan],
    );
    const hornRows = useMemo(() => hornRowsOf(plan.events, plan.piece), [plan]);
    const looks = useMemo<MarcherSlotLook[]>(
        () => [
            {
                body: {
                    bodyType: "neutral-average",
                    skinTone: SKIN_TONES[2],
                    heightClass: 1,
                },
                uniform: sectionUniform(
                    "Color Guard",
                    "up",
                    undefined,
                    MODEL[piece],
                ),
            },
        ],
        [piece],
    );
    const assets = useMarcherAssets(HEIGHT_CLASSES);
    const { bodies } = useMarcherBodies(
        assets,
        clips,
        looks,
        "high",
        "left",
        undefined,
        hornRows,
    );

    const canvasRef = useRef<HTMLCanvasElement>(null);
    const stageRef = useRef<ScrubStage | null>(null);
    useEffect(() => {
        const stage = new ScrubStage(canvasRef.current!);
        stageRef.current = stage;
        return () => {
            stage.dispose();
            stageRef.current = null;
        };
    }, []);

    // the count stays inside what the plan scrubs
    const count = Math.min(plan.end, Math.max(plan.start, t));
    const latest = useRef({ plan, state, count, bodies });
    latest.current = { plan, state, count, bodies };

    /** Sets the Horn/Equipment channel to the event the plan plays at count `at`, as `MarcherMotion` does over a show. */
    const playAt = useCallback((at: number) => {
        const { plan, state, bodies } = latest.current;
        bodies?.setHorn(0, playOf(plan, bodies, at));
        bodies?.setClip(0, feetOf(plan, bodies, state.feet, at));
    }, []);

    /** The stage's frame at count `at`, with what the channel played before it. */
    const stageFrame = useCallback((at: number): StageFrame => {
        const { plan, state, bodies } = latest.current;
        return {
            ...frameAt(plan, state, at),
            hornAt: bodies
                ? (count) => playOf(plan, bodies, count - BASE_COUNT)
                : undefined,
            feetAt: bodies
                ? (count) =>
                      feetOf(plan, bodies, state.feet, count - BASE_COUNT)
                : undefined,
            bodyAt: (count) => {
                const pose =
                    plan.legs && legPoseAt(plan.legs, STANDS, 0, count, 0);
                return pose && bodyOfLegs(pose);
            },
            inPlaneAt: (count) =>
                silkInPlaneAt(
                    plan.events,
                    hornEventAt(plan.events, count),
                    count,
                ),
        };
    }, []);

    const draw = useCallback(() => {
        const { state, count } = latest.current;
        playAt(count);
        stageRef.current?.draw(stageFrame(count), viewsOf(state.view));
    }, [playAt, stageFrame]);

    // what the channels play, as `MarcherMotion` sets them from a show's events
    useEffect(() => {
        const stage = stageRef.current;
        if (!stage) return;
        stage.setBodies(bodies);
        draw();
        return () => stage.setBodies(null);
    }, [bodies, plan, feet, draw]);
    useEffect(draw);
    useEffect(() => {
        window.addEventListener("resize", draw);
        return () => window.removeEventListener("resize", draw);
    }, [draw]);

    // the query string is the state; while playing it waits for the pause
    useEffect(() => {
        if (playing) return;
        window.history.replaceState(
            null,
            "",
            stateSearch({ ...state, t: count }),
        );
    }, [state, count, playing]);

    useEffect(() => {
        if (!playing) return;
        let frame = 0;
        let last = performance.now();
        const tick = (now: number) => {
            const { plan, state, count } = latest.current;
            const next = count + ((now - last) / 60000) * state.bpm;
            last = now;
            // round the loop: from the end back to the start
            set({ t: next > plan.end ? plan.start : next });
            frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(frame);
    }, [playing, set]);

    const ready =
        !!bodies &&
        [...hornRows, ...clips].every((r) => bodies.bake.rows[r] !== undefined);
    useEffect(() => {
        window.scrub = {
            ready,
            info: () => {
                const { plan } = latest.current;
                return {
                    kind: plan.kind,
                    start: plan.start,
                    end: plan.end,
                    rows: hornRows,
                    peakFt: plan.toss ? plan.toss.peak / FT : null,
                    nudge: plan.toss?.nudge ?? 0,
                    turns: plan.toss?.turns ?? null,
                    length: plan.toss?.length ?? null,
                    natural: plan.toss?.natural ?? null,
                    catchAt: plan.toss?.catchAt ?? null,
                    tablePeakFt: plan.toss ? plan.toss.tablePeak / FT : null,
                    warning: plan.toss?.warning ?? null,
                };
            },
            shot: (at, which, width, height) => {
                const { plan } = latest.current;
                const stage = stageRef.current;
                if (!stage) throw new Error("the stage isn't up");
                playAt(at);
                return {
                    url: stage.shot(stageFrame(at), which, width, height),
                    note: noteAt(plan, at),
                };
            },
        };
        return () => {
            delete window.scrub;
        };
    }, [ready, hornRows, playAt, stageFrame]);

    const stepTo = (to: number) => {
        setPlaying(false);
        // onto the step's grid, which starts at the first click
        set({ t: Math.round(to / step) * step });
    };
    const moves = movesOf(piece);
    const positions = positionsOf(piece);
    const note = noteAt(plan, count);
    const numbered = plan.move?.air?.turns === "setting";
    const maxTurns = plan.move?.air?.peaks?.length ?? MAX_TOSS;
    const natural = naturalLength({ piece, move, from, turns, bpm }) ?? length;
    const missing = bodies
        ? hornRows.filter((r) => bodies.bake.rows[r] === undefined)
        : [];

    return (
        <div className="bg-bg-1 text-text flex h-screen w-screen">
            <aside className="border-stroke bg-fg-1 flex w-280 shrink-0 flex-col gap-16 overflow-y-auto border-r p-16">
                <h1 className="text-h5">Guard move scrub</h1>
                <Field label="Piece">
                    <SegmentedTextSwitch
                        ariaLabel="Piece"
                        options={PIECES.map((p) => ({
                            value: p,
                            label: PIECE_LABEL[p],
                        }))}
                        selected={piece}
                        setSelected={(p) => {
                            const next = p as GuardFamilyId;
                            const at = positionsOf(next);
                            setPlaying(false);
                            set({
                                piece: next,
                                move: movesOf(next)[0] ?? at[0],
                                from: at[0],
                                to: null,
                                t: 0,
                            });
                        }}
                    />
                </Field>
                <Field label="Move or position">
                    <Select
                        value={move}
                        onValueChange={(v) => set({ move: v, t: 0 })}
                    >
                        <SelectTriggerButton
                            label="Move or position"
                            className="w-full px-12"
                        />
                        <SelectContent>
                            {moves.length > 0 && (
                                <SelectGroup>
                                    <SelectLabel>Moves</SelectLabel>
                                    {moves.map((id) => (
                                        <SelectItem key={id} value={id}>
                                            {id}
                                        </SelectItem>
                                    ))}
                                </SelectGroup>
                            )}
                            <SelectGroup>
                                <SelectLabel>Positions</SelectLabel>
                                {positions.map((ref) => (
                                    <SelectItem key={ref} value={ref}>
                                        {positionLabel(ref)}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        </SelectContent>
                    </Select>
                </Field>
                <Field
                    label={
                        plan.kind === "move"
                            ? "Position underneath"
                            : "Position before"
                    }
                >
                    <Select
                        value={from}
                        onValueChange={(v) => set({ from: v as HoldRef })}
                    >
                        <SelectTriggerButton
                            label="Position"
                            className="w-full px-12"
                        />
                        <SelectContent>
                            {positions.map((ref) => (
                                <SelectItem key={ref} value={ref}>
                                    {positionLabel(ref)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                {plan.kind === "move" && plan.move?.ends !== undefined && (
                    <p className="text-sub text-text-subtitle">
                        Caught in {plan.move.ends}, where the performer stays.
                    </p>
                )}
                {plan.kind === "move" && plan.move?.ends === undefined && (
                    <Field label="Position after">
                        <Select
                            value={to ?? SAME}
                            onValueChange={(v) =>
                                set({ to: v === SAME ? null : (v as HoldRef) })
                            }
                        >
                            <SelectTriggerButton
                                label="Position after"
                                className="w-full px-12"
                            />
                            <SelectContent>
                                <SelectItem value={SAME}>
                                    the one underneath
                                </SelectItem>
                                {positions.map((ref) => (
                                    <SelectItem key={ref} value={ref}>
                                        {positionLabel(ref)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                )}
                {numbered && (
                    <div className="grid grid-cols-2 items-end gap-8">
                        <NumberField
                            label={`Number (1 to ${maxTurns})`}
                            max={maxTurns}
                            value={turns}
                            min={1}
                            step={1}
                            onChange={(v) => set({ turns: v })}
                        />
                        <Button
                            variant="secondary"
                            size="compact"
                            disabled={length === natural}
                            onClick={() => set({ length: natural, t: 0 })}
                        >
                            Natural length: {natural}
                        </Button>
                    </div>
                )}
                {plan.kind === "move" && (
                    <Field label="Then the same move again">
                        <Select
                            value={again === null ? ONCE : String(again)}
                            onValueChange={(v) =>
                                set({ again: v === ONCE ? null : Number(v) })
                            }
                        >
                            <SelectTriggerButton
                                label="Then again"
                                className="w-full px-12"
                            />
                            <SelectContent>
                                <SelectItem value={ONCE}>no</SelectItem>
                                {AGAIN_OPTIONS.map((gap) => (
                                    <SelectItem key={gap} value={String(gap)}>
                                        {gap === 0
                                            ? "on the count it ends"
                                            : `${counts(gap)} after it ends`}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </Field>
                )}
                <div className="grid grid-cols-2 gap-8">
                    <NumberField
                        label="Length (counts)"
                        value={length}
                        min={0.5}
                        step={1}
                        onChange={(v) => set({ length: v })}
                    />
                    <NumberField
                        label="Tempo (bpm)"
                        value={bpm}
                        min={30}
                        step={4}
                        onChange={(v) => set({ bpm: v })}
                    />
                </div>
                <Field label="Feet">
                    <SegmentedTextSwitch
                        ariaLabel="Feet"
                        options={FEET_OPTIONS}
                        selected={feet}
                        setSelected={(v) => set({ feet: v as Feet })}
                    />
                </Field>
                <Field label="Lower body">
                    <Select
                        value={legs}
                        onValueChange={(v) => set({ legs: v as Legs })}
                    >
                        <SelectTriggerButton
                            label="Lower body"
                            className="w-full px-12"
                        />
                        <SelectContent>
                            {LEGS.map((p) => (
                                <SelectItem key={p} value={p}>
                                    {LEGS_LABEL[p]}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </Field>
                <Field label="View">
                    <SegmentedTextSwitch
                        ariaLabel="View"
                        options={VIEW_OPTIONS}
                        selected={view}
                        setSelected={(v) => set({ view: v as View })}
                    />
                </Field>
                <Field label="Framing">
                    <SegmentedTextSwitch
                        ariaLabel="Framing"
                        options={ZOOM_OPTIONS}
                        selected={zoom}
                        setSelected={(v) => set({ zoom: v as Zoom })}
                    />
                </Field>
                <Field label="Slider steps">
                    <SegmentedTextSwitch
                        ariaLabel="Slider steps"
                        options={STEP_OPTIONS}
                        selected={String(step)}
                        setSelected={(v) => set({ step: Number(v) })}
                    />
                </Field>
                <dl className="text-sub text-text-subtitle mt-auto flex flex-col gap-8">
                    {plan.toss && (
                        <div>
                            <dt className="text-text">Orange line</dt>
                            <dd>
                                Where a {plan.toss.turns} peaks by the table:{" "}
                                {(plan.toss.tablePeak / FT).toFixed(1)} ft off
                                the ground. This one peaks at{" "}
                                {(plan.toss.peak / FT).toFixed(1)} ft, in the
                                air {plan.toss.seconds.toFixed(2)} s; a{" "}
                                {plan.toss.turns} takes{" "}
                                {plan.toss.naturalSeconds.toFixed(2)} s, which
                                is {counts(plan.toss.natural)} at this tempo.
                            </dd>
                        </div>
                    )}
                    <div>
                        <dt className="text-text">Bake rows</dt>
                        {hornRows.map((r) => (
                            <dd key={r} className="font-mono break-all">
                                {r}
                            </dd>
                        ))}
                    </div>
                </dl>
            </aside>
            <main className="flex min-w-0 flex-1 flex-col">
                <div className="relative min-h-0 flex-1">
                    <canvas
                        ref={canvasRef}
                        className="absolute inset-0 size-full"
                        data-testid="scrub-canvas"
                    />
                    <div className="text-sub pointer-events-none absolute inset-x-0 top-8 flex justify-around font-medium text-[#1f2937]">
                        {viewsOf(view).map((v) => (
                            <span key={v}>
                                {v === "front"
                                    ? "Front"
                                    : "Side (the performer's right)"}
                            </span>
                        ))}
                    </div>
                    {!ready && (
                        <div className="text-body absolute inset-0 grid place-items-center text-[#1f2937]">
                            Loading the performer…
                        </div>
                    )}
                </div>
                <div className="border-stroke bg-fg-1 flex items-center gap-12 border-t px-16 py-12">
                    <Button
                        variant="secondary"
                        size="compact"
                        content="icon"
                        aria-label={playing ? "Pause" : "Play"}
                        disabled={plan.end <= plan.start}
                        onClick={() => setPlaying((p) => !p)}
                    >
                        {playing ? <PauseIcon /> : <PlayIcon />}
                    </Button>
                    <Button
                        variant="secondary"
                        size="compact"
                        content="icon"
                        aria-label="Step back"
                        disabled={count <= plan.start}
                        onClick={() =>
                            stepTo(Math.max(plan.start, count - step))
                        }
                    >
                        <CaretLeftIcon />
                    </Button>
                    <Button
                        variant="secondary"
                        size="compact"
                        content="icon"
                        aria-label="Step forward"
                        disabled={count >= plan.end}
                        onClick={() => stepTo(Math.min(plan.end, count + step))}
                    >
                        <CaretRightIcon />
                    </Button>
                    <Slider
                        aria-label="Count"
                        aria-valuetext={`Count ${count}`}
                        className="w-auto flex-1"
                        min={plan.start}
                        max={Math.max(plan.end, plan.start + step)}
                        step={step}
                        disabled={plan.end <= plan.start}
                        value={[count]}
                        onValueChange={([v]) => stepTo(v)}
                    />
                    <div
                        className="text-body shrink-0 font-mono whitespace-nowrap"
                        data-testid="scrub-readout"
                    >
                        count {count.toFixed(2)}
                        {note && (
                            <span className="text-text-subtitle">
                                {" "}
                                · {note}
                            </span>
                        )}
                        {plan.toss && (
                            <span className="text-text-subtitle">
                                {" "}
                                · {tossLine(plan)}
                            </span>
                        )}
                        {plan.toss?.warning && (
                            <span
                                className="text-red"
                                data-testid="scrub-warning"
                            >
                                {" "}
                                · {plan.toss.warning}
                            </span>
                        )}
                    </div>
                </div>
                {missing.length > 0 && (
                    <p className="text-sub text-red px-16 pb-8">
                        No bake row for {missing.join(", ")}: the performer
                        holds the position underneath.
                    </p>
                )}
            </main>
        </div>
    );
}
