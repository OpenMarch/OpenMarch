import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslate } from "@tolgee/react";
import { Input } from "@openmarch/ui";
import clsx from "clsx";
import type { CueChoice, CueKind } from "@/cues/cueChoice";
import { parseCueText, type CueWord } from "@/cues/cueText";
import { formatDegrees } from "@/cues/facing";
import { useToolbarTabStore } from "@/stores/ToolbarTabStore";

/** Each tab's example, so the box shows how it's written */
const EXAMPLE = {
    equipment: "toolbar.cues.typeEquipment",
    facing: "toolbar.cues.typeFacing",
    visible: "toolbar.cues.typeVisible",
} as const satisfies Record<CueKind, string>;

/**
 * The cue tabs' typed box: "back 4", "rifle", "hide" (`parseCueText`), in any cue tab. What it
 * understood shows under it, and on the field, as it's typed; Enter sets it.
 */
export default function CueTypedBox({
    kind,
    words,
    disabledReason,
    onTyped,
    onChoose,
}: {
    kind: CueKind;
    words: readonly CueWord[];
    disabledReason?: string;
    onTyped: (choice: CueChoice | null) => void;
    onChoose: (choice: CueChoice) => void;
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
        const read = parseCueText(next, words, kind);
        onTyped(read && "choice" in read ? read.choice : null);
    };
    const said = (() => {
        if (!parsed) return null;
        if ("error" in parsed)
            return t(
                parsed.error === "noCounts"
                    ? "toolbar.cues.typedNoCounts"
                    : "toolbar.cues.typedUnknown",
            );
        const { choice, word, counts } = parsed;
        const name =
            word ??
            (choice.kind === "facing" && choice.choice.kind === "angle"
                ? formatDegrees(choice.choice.degrees)
                : "");
        if (!counts) return name;
        return t(
            choice.kind === "facing"
                ? "toolbar.cues.typedTurn"
                : "toolbar.cues.typedFor",
            { name, count: counts },
        );
    })();
    const wrong = parsed !== null && "error" in parsed;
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
                    if (e.key !== "Enter" || !parsed || "error" in parsed)
                        return;
                    onChoose(parsed.choice);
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
                </span>
            )}
        </div>
    );
}
