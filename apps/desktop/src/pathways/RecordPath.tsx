/**
 * Record path: the command handlers, the Paths tab's Record button and the count shown
 * over the field while a take counts in or records. The take itself is `recordPathStore.ts`.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import {
    Button,
    Input,
    Select,
    SelectContent,
    SelectItem,
    SegmentedTextSwitch,
    SelectTriggerCompact,
} from "@openmarch/ui";
import { useRecordSmooth } from "./recordSmooth";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useIsPlaying } from "@/context/IsPlayingContext";
import { useTimingObjects } from "@/hooks";
import { allMarcherRowsQueryOptions } from "@/hooks/queries";
import { formatAndList } from "@/utilities/formatList";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { runAction } from "@/shortcuts/registry";
import clsx from "clsx";
import { PlayIcon, RecordIcon, StopIcon } from "@phosphor-icons/react";
import ActionButton from "@/shortcuts/ActionButton";
import { Tip } from "@/components/ui/Tip";
import ToolbarSection from "@/components/toolbar/ToolbarSection";
import { TOOL_BUTTON } from "./PathPenButton";
import {
    COUNT_IN_MAX,
    countInFor,
    setRecordCountIn,
    useRecordCountIn,
    type CountInUnit,
} from "./recordCountIn";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import tolgee from "@/global/singletons/Tolgee";
import {
    discardRecordPath,
    flashRecordDone,
    leaveRecordMode,
    playRecordWindow,
    setTakeSmooth,
    toggleRecordPath,
    useRecordPathStore,
} from "./recordPathStore";

/** Typing in a field keeps its keys */
const typing = (target: EventTarget | null): boolean =>
    target instanceof HTMLElement &&
    (target.isContentEditable ||
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT");

const noPlayback = () => {};

/**
 * Keys Record mode lets through besides its own (Space, Escape): modifiers alone (Shift-click
 * adds a marcher), undo and redo, save, and Tab between the bar's controls
 */
function passesInRecordMode(event: KeyboardEvent): boolean {
    if (["Shift", "Control", "Alt", "Meta", "Tab"].includes(event.key))
        return true;
    const mod = event.ctrlKey || event.metaKey;
    if (!mod || event.altKey) return false;
    return ["z", "y", "s"].includes(event.key.toLowerCase());
}

/** On the Record bar, or in a menu opened from it */
const inRecordBar = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    target.closest(
        '[data-testid="record-mode-bar"], [data-radix-popper-content-wrapper]',
    ) !== null;

/** In a menu opened from the Record bar (portaled out of it) */
const inBarMenu = (target: EventTarget | null): boolean =>
    target instanceof Element &&
    target.closest("[data-radix-popper-content-wrapper]") !== null;

/** Whether a press lands on the shaded app: inside a part Record mode made inert */
const onShadedApp = (event: PointerEvent): boolean =>
    [...document.querySelectorAll("#app [inert]")].some((el) => {
        const r = el.getBoundingClientRect();
        return (
            event.clientX >= r.left &&
            event.clientX <= r.right &&
            event.clientY >= r.top &&
            event.clientY <= r.bottom
        );
    });

/** Record path and Make speed even, for the editor's action handlers */
export function useRecordPathActions(): void {
    const { countGrid } = useTimingObjects()!;
    const setIsPlaying = useIsPlaying()?.setIsPlaying ?? noPlayback;
    const phase = useRecordPathStore((s) => s.phase);
    useActionHandler("recordPath", () => {
        void toggleRecordPath({ countGrid, setIsPlaying });
    });
    // Record mode's keys, before anything else hears them: Space records a take (or ends one and
    // keeps it); Escape throws a take away, or leaves Record mode between takes. While a take
    // saves, every key waits (a Space then would start the show's own playback)
    useEffect(() => {
        if (phase === "idle") return;
        const onKey = (event: KeyboardEvent) => {
            if (typing(event.target)) return;
            // A menu opened from the bar (the count-in's unit) keeps its keys: Escape closes it
            if (inBarMenu(event.target)) return;
            if (phase === "saving") {
                if (["Shift", "Control", "Alt", "Meta"].includes(event.key))
                    return;
                event.preventDefault();
                event.stopImmediatePropagation();
                return;
            }
            const plain =
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey &&
                !event.shiftKey;
            if (event.key === " " && plain) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (!event.repeat)
                    void toggleRecordPath({ countGrid, setIsPlaying });
                return;
            }
            // Shift+Space plays the window back (Space alone records)
            if (
                event.key === " " &&
                event.shiftKey &&
                !event.altKey &&
                !event.ctrlKey &&
                !event.metaKey
            ) {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (!event.repeat && phase === "armed") playRecordWindow();
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                event.stopImmediatePropagation();
                if (phase === "armed") leaveRecordMode();
                else discardRecordPath();
                return;
            }
            // Every other shortcut waits until Done: the takes own the field (owner, 2026-12-03).
            // The bar's own controls, and the count-in's menu, keep their keys
            if (passesInRecordMode(event) || inRecordBar(event.target)) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            if (!event.repeat) flashRecordDone();
        };
        // A press on the shaded app (inert, so it reaches no control) flashes Done
        const onPress = (event: PointerEvent) => {
            if (onShadedApp(event)) flashRecordDone();
        };
        window.addEventListener("keydown", onKey, { capture: true });
        window.addEventListener("pointerdown", onPress, { capture: true });
        return () => {
            window.removeEventListener("keydown", onKey, { capture: true });
            window.removeEventListener("pointerdown", onPress, {
                capture: true,
            });
        };
    }, [phase, countGrid, setIsPlaying]);
}

/**
 * Record in the toolbar's Paths tab, beside the Path pen: a take becomes an exact path, so it sits
 * with the other ways to make one, not on the transport, where a red dot reads as screen recording
 * (owner, 2026-12-02). Lit while Record mode is armed or a take runs; greyed, with the reason, when
 * nothing is selected.
 */
export function RecordPathToolButton({ performers }: { performers: number }) {
    const phase = useRecordPathStore((s) => s.phase);
    const on = phase === "countIn" || phase === "recording";
    const armed = phase === "armed";
    const label = tolgee.t("pathways.record.button", "Record path");
    const refusal =
        phase === "idle" && performers === 0
            ? tolgee.t(
                  "pathways.record.selectFirst",
                  "Select the marchers to record first",
              )
            : null;
    const tip = refusal
        ? `${label}: ${refusal}`
        : on
          ? tolgee.t("pathways.record.stop", "Stop and keep")
          : armed
            ? tolgee.t("pathways.record.take", "Record take")
            : label;
    return (
        <ToolbarSection aria-label={label}>
            <Tip label={tip} action={refusal ? undefined : "recordPath"}>
                <span>
                    <ActionButton
                        action="recordPath"
                        tooltip=""
                        disabled={refusal !== null}
                        aria-pressed={on || armed}
                        aria-label={label}
                        data-testid="toolbar-record-path"
                        className={clsx(
                            TOOL_BUTTON,
                            on || armed ? "text-red" : "text-text",
                        )}
                    >
                        <RecordIcon
                            size={22}
                            weight={on || armed ? "fill" : "regular"}
                            className={clsx("text-red", on && "animate-pulse")}
                        />
                        {tolgee.t("pathways.toolbar.record", "Record")}
                    </ActionButton>
                </span>
            </Tip>
        </ToolbarSection>
    );
}

/**
 * Record mode's frame: a red line round the field, the one part of the app that takes input while
 * the rest is shaded (owner, 2026-12-03)
 */
export function RecordModeFrame() {
    const on = useRecordPathStore((s) => s.phase !== "idle");
    if (!on) return null;
    return (
        <div
            aria-hidden
            data-testid="record-mode-frame"
            className="border-red rounded-6 pointer-events-none absolute inset-0 z-30 border-2"
        />
    );
}

/** Pulses its element (Done) each time Record mode is nudged: a press or key it doesn't take */
function useFlashOnNudge<T extends HTMLElement>() {
    const ref = useRef<T>(null);
    const nudge = useRecordPathStore((s) => s.nudge);
    useEffect(() => {
        const el = ref.current;
        if (nudge === 0 || !el || typeof el.animate !== "function") return;
        const reduced = window.matchMedia?.(
            "(prefers-reduced-motion: reduce)",
        ).matches;
        const animation = el.animate(
            reduced
                ? [
                      { boxShadow: "0 0 0 2px var(--color-red)" },
                      { boxShadow: "0 0 0 2px transparent" },
                  ]
                : [
                      {
                          transform: "scale(1)",
                          boxShadow: "0 0 0 0 var(--color-red)",
                      },
                      {
                          transform: "scale(1.12)",
                          boxShadow: "0 0 0 4px var(--color-red)",
                      },
                      {
                          transform: "scale(1)",
                          boxShadow: "0 0 0 0 transparent",
                      },
                  ],
            { duration: 450, easing: "ease-out" },
        );
        return () => animation.cancel();
    }, [nudge]);
    return ref;
}

/** How long the timeline's wipe across the recorded window takes */
const WIPE_MS = 600;

/**
 * Record mode's window on the timeline, start flag to playhead, tinted red: it wipes across from
 * the start flag on arming and after each take, so where a take records is plain (owner,
 * 2026-12-02). Drawn over the edit window's band (`TimelineSelectionRange`), at its pixels: the
 * window recorded is that window (moving either line leaves Record mode).
 */
export function RecordRangeTint({
    left,
    width,
    top,
    height,
}: {
    left: number;
    width: number;
    top: number;
    height: number;
}) {
    const range = useRecordPathStore((s) => s.range);
    const wipe = useRecordPathStore((s) => s.wipe);
    const shown = range !== null;
    const ref = useRef<HTMLSpanElement>(null);
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof el.animate !== "function") return;
        if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches)
            return;
        const animation = el.animate(
            [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
            { duration: WIPE_MS, easing: "cubic-bezier(0.3, 0.7, 0.2, 1)" },
        );
        return () => animation.cancel();
    }, [wipe, shown]);
    if (!range) return null;
    return (
        <span
            ref={ref}
            aria-hidden="true"
            data-testid="timeline-record-range"
            className="bg-red/20 border-red pointer-events-none absolute z-30 origin-left border-x-2"
            style={{ left, width, top, height }}
        />
    );
}

/**
 * Record mode's bar over the field (as Edit move's): what's armed, Record take and Done. While a
 * take counts in or records, the big count instead.
 */
export function RecordPathCounter() {
    const phase = useRecordPathStore((s) => s.phase);
    if (phase === "armed") return <RecordModeBar />;
    return <TakeCounter />;
}

function RecordModeBar() {
    const { t } = useTranslate();
    const moveLabel = useRecordPathStore((s) => s.moveLabel);
    const counts = useRecordPathStore((s) => s.counts);
    const count = useSelectedMarchers()?.selectedMarchers.length ?? 0;
    const lastTake = useRecordPathStore((s) => s.lastTake);
    const doneRef = useFlashOnNudge<HTMLButtonElement>();
    const { data: rows } = useQuery(allMarcherRowsQueryOptions());
    const recordedNames = useMemo(() => {
        if (!lastTake) return null;
        const names = new Map((rows ?? []).map((m) => [m.id, m.drill_number]));
        return formatAndList(lastTake.map((id) => names.get(id) ?? `#${id}`));
    }, [lastTake, rows]);
    // Two rows inside the field, wrapping rather than running off it on a laptop or tablet: what
    // is armed and what to do next, then the controls
    return (
        <div
            data-testid="record-mode-bar"
            data-field-layer="task"
            className="border-red bg-bg-1 text-text rounded-6 text-sub pointer-events-auto absolute top-[calc(var(--field-top-inset,0px)+8px)] left-1/2 z-40 flex w-max max-w-[min(720px,calc(100%-32px))] -translate-x-1/2 flex-col gap-6 border px-12 py-8 shadow-md"
        >
            <div className="flex flex-wrap items-center gap-x-12 gap-y-2">
                <span className="text-red flex items-center gap-6 font-medium">
                    <span
                        aria-hidden
                        className="bg-red block size-8 rounded-full"
                    />
                    {t("pathways.record.mode")}
                </span>
                <span className="text-sub">
                    {moveLabel
                        ? t("pathways.record.readyLine", {
                              move: moveLabel,
                              counts,
                              count,
                          })
                        : t("pathways.record.readyLineNoPage", {
                              counts,
                              count,
                          })}
                </span>
            </div>
            <span
                role="status"
                className="text-text-subtitle text-sub"
                data-testid="record-mode-hint"
            >
                {recordedNames
                    ? t("pathways.record.recordedHint", {
                          marchers: recordedNames,
                      })
                    : t("pathways.record.readyHint")}
            </span>
            <div className="flex flex-wrap items-center gap-x-12 gap-y-6">
                <SmoothSwitch />
                <CountInControl />
                <span className="grow" />
                <PlayWindowButton />
                <Tip label={t("pathways.record.take")} shortcut="Space">
                    <Button
                        size="compact"
                        variant="primary"
                        onClick={() => runAction("recordPath")}
                        data-testid="record-mode-take"
                    >
                        {t("pathways.record.take")}
                    </Button>
                </Tip>
                <Tip label={t("pathways.record.doneTip")} shortcut="Escape">
                    <Button
                        ref={doneRef}
                        size="compact"
                        variant="secondary"
                        onClick={() => leaveRecordMode()}
                        data-testid="record-mode-done"
                    >
                        {t("pathways.record.doneLabel")}
                    </Button>
                </Tip>
            </div>
        </div>
    );
}

/**
 * Smooth / Exact (owner, 2026-12-03): how a take is saved, smooth by default. Right after a take,
 * switching saves that take again the other way.
 */
function SmoothSwitch() {
    const { t } = useTranslate();
    const smooth = useRecordSmooth();
    const option = (value: "smooth" | "exact", tip: string) => ({
        value,
        label: t(`pathways.record.${value}`),
        testId: `record-mode-${value}`,
        wrap: (item: React.ReactElement) => <Tip label={tip}>{item}</Tip>,
    });
    return (
        <SegmentedTextSwitch
            ariaLabel={t("pathways.record.smoothLabel")}
            testId="record-mode-smoothing"
            className="shrink-0 flex-nowrap"
            selected={smooth ? "smooth" : "exact"}
            setSelected={(value) => void setTakeSmooth(value === "smooth")}
            options={[
                option("smooth", t("pathways.record.smoothTip")),
                option("exact", t("pathways.record.exactTip")),
            ]}
        />
    );
}

/** Play (or Stop while it plays): the window once with the music, to see and hear the takes */
function PlayWindowButton() {
    const { t } = useTranslate();
    const playing = useTimelineSelectionStore((s) => s.playback !== null);
    const label = playing
        ? t("pathways.record.stopPlayback")
        : t("pathways.record.play");
    return (
        <Tip label={t("pathways.record.playTip")} shortcut="Shift + Space">
            <Button
                size="compact"
                variant="secondary"
                onClick={() => playRecordWindow()}
                aria-pressed={playing}
                data-testid="record-mode-play"
                className="flex items-center gap-6"
            >
                {playing ? <StopIcon size={14} /> : <PlayIcon size={14} />}
                {label}
            </Button>
        </Tip>
    );
}

/**
 * Record mode's count-in: how many counts or measures play before a take, music included
 * (owner, 2026-12-02). Kept between shows. Measures only where the show has them.
 */
function CountInControl() {
    const { t } = useTranslate();
    const measured = useTimingObjects()?.countGrid.measured ?? false;
    const countIn = countInFor(useRecordCountIn(), measured);
    const [draft, setDraft] = useState<string | null>(null);
    const commit = (text: string) => {
        setDraft(null);
        const amount = Number.parseInt(text, 10);
        if (Number.isFinite(amount))
            setRecordCountIn({ amount, unit: countIn.unit });
    };
    return (
        <span className="flex items-center gap-6" data-testid="record-count-in">
            <span className="text-text-subtitle">
                {t("pathways.record.countInLabel")}
            </span>
            <Input
                compact
                type="number"
                inputMode="numeric"
                min={0}
                max={COUNT_IN_MAX}
                className="w-48 text-center"
                aria-label={t("pathways.record.countInAmount")}
                data-testid="record-count-in-amount"
                value={draft ?? String(countIn.amount)}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={(e) => commit(e.target.value)}
                onKeyDown={(e) => {
                    // Enter keeps it and hands Space back to Record take
                    if (e.key === "Enter" || e.key === "Escape") {
                        e.stopPropagation();
                        if (e.key === "Escape") setDraft(null);
                        e.currentTarget.blur();
                    }
                }}
            />
            {measured ? (
                <Select
                    value={countIn.unit}
                    onValueChange={(unit) =>
                        setRecordCountIn({
                            amount: countIn.amount,
                            unit: unit as CountInUnit,
                        })
                    }
                >
                    <SelectTriggerCompact
                        label={t("pathways.record.countInUnit")}
                    />
                    <SelectContent>
                        <SelectItem value="measures">
                            {t("pathways.record.countInMeasures", {
                                count: countIn.amount,
                            })}
                        </SelectItem>
                        <SelectItem value="counts">
                            {t("pathways.record.countInCounts", {
                                count: countIn.amount,
                            })}
                        </SelectItem>
                    </SelectContent>
                </Select>
            ) : (
                <span>
                    {t("pathways.record.countInCounts", {
                        count: countIn.amount,
                    })}
                </span>
            )}
        </span>
    );
}

/** The big count over the field: 4 3 2 1 while counting in, then the count playing */
function TakeCounter() {
    const { t } = useTranslate();
    const { phase, countIn, count, counts } = useRecordPathStore();
    if (phase !== "countIn" && phase !== "recording") return null;
    // The card lets field presses through (the take's drag can start anywhere); only its buttons
    // take presses: Stop and Discard, so a take ends without a keyboard (tablet parity)
    return (
        <div
            className="pointer-events-none absolute top-12 left-80 z-40 flex"
            data-testid="record-path-counter"
        >
            <div className="bg-bg-1/90 border-stroke rounded-6 flex flex-col items-center border px-16 py-8 shadow-md">
                <div className="text-text text-h1 leading-none font-bold tabular-nums">
                    {phase === "countIn" ? countIn : count}
                </div>
                <div className="text-sub mt-4">
                    {phase === "countIn" ? (
                        t("pathways.record.countIn")
                    ) : (
                        <span className="flex items-center gap-6">
                            <span className="text-red flex items-center gap-6 font-medium">
                                <span
                                    aria-hidden
                                    className="bg-red block size-8 rounded-full"
                                />
                                {t("pathways.record.recording")}
                            </span>
                            · {t("pathways.record.countOf", { count, counts })}
                        </span>
                    )}
                </div>
                <div className="text-text-subtitle text-sub mt-4">
                    {t("pathways.record.hint")}
                </div>
                <div className="pointer-events-auto mt-8 flex gap-8">
                    <Tip label={t("pathways.record.stopTip")} shortcut="Space">
                        <Button
                            size="compact"
                            variant="primary"
                            onClick={() => runAction("recordPath")}
                            data-testid="record-take-stop"
                        >
                            {t("pathways.record.stopLabel")}
                        </Button>
                    </Tip>
                    <Tip
                        label={t("pathways.record.discardTip")}
                        shortcut="Escape"
                    >
                        <Button
                            size="compact"
                            variant="secondary"
                            onClick={() => discardRecordPath()}
                            data-testid="record-take-discard"
                        >
                            {t("pathways.record.discardLabel")}
                        </Button>
                    </Tip>
                </div>
            </div>
        </div>
    );
}
