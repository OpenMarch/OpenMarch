import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslate } from "@tolgee/react";
import { Input } from "@openmarch/ui";
import clsx from "clsx";
import { isLibraryChoice, type CueKind } from "@/cues/cueChoice";
import { parseCueText, type CueWord, type ParsedCueText } from "@/cues/cueText";
import { formatDegrees } from "@/cues/facing";
import type { CueEntry, EntryPlan } from "@/cues/useCueCommands";
import { formatAndList } from "@/utilities/formatList";
import { useToolbarTabStore } from "@/stores/ToolbarTabStore";

/** Each tab's example, so the box shows how it's written */
const EXAMPLE = {
    position: "toolbar.cues.typePosition",
    posture: "toolbar.cues.typePosture",
    facing: "toolbar.cues.typeFacing",
    equipment: "toolbar.cues.typeEquipment",
    visible: "toolbar.cues.typeVisible",
} as const satisfies Record<CueKind, string>;

/** Why what was typed can't be entered, in words */
const WRONG = {
    unknown: "toolbar.cues.typedUnknown",
    noCounts: "toolbar.cues.typedNoCounts",
    noRepeat: "toolbar.cues.typedNoRepeat",
} as const;

/** What was understood, as the commands take it */
const entryOf = (read: ParsedCueText | null): CueEntry | null =>
    read && "choice" in read
        ? {
              choice: read.choice,
              also: read.also.map((other) => other.choice),
              times: read.times,
          }
        : null;

/**
 * The cue tabs' typed box: "back 4", "rifle", "hide", "down 4", "toss", "drop 2 x4"
 * (`parseCueText`), in any cue tab. What it understood shows under it, and on the field, as it's
 * typed; Enter sets it, empties the box and leaves the cursor in it, so a run of entries is typed
 * without the pointer. Quieter lines under it say what else will happen: how far the playhead
 * then moves with Step entry on (UI-34), that a change was shortened to the room it has (UI-36),
 * and that fewer of a repeat fit than were asked for (UI-37).
 */
export default function CueTypedBox({
    kind,
    words,
    disabledReason,
    onTyped,
    onChoose,
    planOf,
}: {
    kind: CueKind;
    words: readonly CueWord[];
    disabledReason?: string;
    onTyped: (entry: CueEntry | null) => void;
    onChoose: (entry: CueEntry) => void;
    /** What entering it now would do (`CueCommands.planEntry`), for the lines under the box */
    planOf?: (entry: CueEntry) => EntryPlan;
}) {
    const { t } = useTranslate();
    const [text, setText] = useState("");
    const box = useRef<HTMLInputElement>(null);
    const typeNext = useToolbarTabStore((s) => s.typeNext);
    useEffect(() => {
        if (!typeNext) return;
        box.current?.focus();
        useToolbarTabStore.getState().setTypeNext(false);
    }, [typeNext]);
    const parsed = useMemo(
        () => parseCueText(text, words, kind),
        [text, words, kind],
    );
    const change = (next: string) => {
        setText(next);
        onTyped(entryOf(parseCueText(next, words, kind)));
    };
    const entry = entryOf(parsed);
    const plan = entry && planOf ? planOf(entry) : null;
    const said = (() => {
        if (!parsed) return null;
        if ("error" in parsed) return t(WRONG[parsed.error]);
        const { choice, word, also, times } = parsed;
        const first =
            word ??
            (choice.kind === "facing" && choice.choice.kind === "angle"
                ? formatDegrees(choice.choice.degrees)
                : "");
        // Every group's toss or spin, where the word is more than one group's (UI-38)
        const name =
            also.length > 0
                ? formatAndList([first, ...also.map((other) => other.word)])
                : first;
        // A change shortened to the room it has is said as it will be written
        const counts = plan?.lead ?? parsed.counts;
        const said = !counts
            ? name
            : t(
                  choice.kind === "facing"
                      ? "toolbar.cues.typedTurn"
                      : // A lasting position or posture changes over its counts (typed, or
                        // its own cut to the room it has); a toss takes them
                        isLibraryChoice(choice) &&
                          (choice.transition !== undefined ||
                              plan?.lead != null)
                        ? "toolbar.cues.typedOver"
                        : "toolbar.cues.typedFor",
                  { name, count: counts },
              );
        return times > 1
            ? t("toolbar.cues.typedTimes", { entry: said, times })
            : said;
    })();
    const wrong = parsed !== null && "error" in parsed;
    const steps = plan?.step && plan.step.to !== null ? plan.step.counts : null;
    // The counts the change would have taken (typed, or the value's own), where it was shortened
    const cutFrom = plan?.lead != null ? plan.leadFrom : null;
    return (
        <div className="relative shrink-0">
            <Input
                ref={box}
                compact
                data-testid="cue-typed-box"
                aria-label={t("toolbar.cues.typeLabel")}
                aria-invalid={wrong || undefined}
                placeholder={t(EXAMPLE[kind])}
                disabled={disabledReason !== undefined}
                className="w-144 @max-[1000px]:w-112"
                value={text}
                onChange={(e) => change(e.target.value)}
                onKeyDown={(e) => {
                    // The app's own keys (Space, letters) stay out of it
                    e.stopPropagation();
                    if (e.key === "Escape") {
                        change("");
                        e.currentTarget.blur();
                    }
                    if (e.key !== "Enter" || !entry) return;
                    onChoose(entry);
                    change("");
                }}
                onBlur={() => onTyped(null)}
                onFocus={() => change(text)}
            />
            {said && (
                <span
                    role="status"
                    data-testid="cue-typed-says"
                    // Over the field: beside the box it would push the choices along as you type
                    className={clsx(
                        "rounded-6 border-stroke bg-modal shadow-modal text-sub absolute top-full left-0 z-40 mt-8 border px-8 py-4 whitespace-nowrap",
                        wrong ? "text-text-subtitle" : "text-accent",
                    )}
                >
                    {said}
                    {cutFrom !== null && (
                        <span
                            data-testid="cue-typed-cut"
                            className="text-text-subtitle block"
                        >
                            {t("toolbar.cues.typedLeadCut", { count: cutFrom })}
                        </span>
                    )}
                    {plan?.stoppedBy != null && (
                        <span
                            data-testid="cue-typed-fits"
                            className="text-text-subtitle block"
                        >
                            {t(
                                plan.stoppedBy === "next"
                                    ? "toolbar.cues.typedFitsNext"
                                    : "toolbar.cues.typedFitsEnd",
                                { count: plan.times },
                            )}
                        </span>
                    )}
                    {steps !== null && (
                        <span
                            data-testid="cue-typed-steps"
                            className="text-text-subtitle block"
                        >
                            {t("toolbar.cues.typedSteps", { count: steps })}
                        </span>
                    )}
                </span>
            )}
        </div>
    );
}
