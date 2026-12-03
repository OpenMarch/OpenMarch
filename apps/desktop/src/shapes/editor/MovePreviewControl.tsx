import clsx from "clsx";
import { PlayIcon, StopIcon } from "@phosphor-icons/react";
import { Slider } from "@openmarch/ui";
import tolgee from "@/global/singletons/Tolgee";
import { Tip } from "@/components/ui/Tip";
import { runAction } from "@/shortcuts/registry";
import { scrubMovePreview, useMovePreviewStore } from "../tool/movePreview";
import { usePickStore } from "../tool/pickByHand";
import { keepFocus } from "./keepFocus";

/**
 * Preview on the open shape or a selected placed one (09-who-goes-where.md, owner): play the move
 * quickly, the marchers walking from where they start to their spots, or drag the slider through
 * it, before placing or after.
 * A press doesn't keep the focus, so Enter still places and Escape still discards.
 */
export function MovePreviewControl({
    refusal = null,
}: {
    /** Why there's no move to preview here (a placed shape nobody walks into), greyed if any */
    refusal?: string | null;
}) {
    const refused = refusal !== null;
    const t = useMovePreviewStore((s) => s.t);
    const playing = useMovePreviewStore((s) => s.playing);
    // While picking by hand, Space plays it (instead of the show)
    const picking = usePickStore((s) => s.session !== null);
    const label = tolgee.t("shapes.edit.preview.label", "Preview");
    const tip = tolgee.t(
        "shapes.edit.preview.tip",
        "Watch the marchers walk from where they start to their spots",
    );
    return (
        <span
            className="flex shrink-0 items-center gap-6"
            data-testid="shape-move-preview"
        >
            <Tip
                label={label}
                hint={refusal ?? tip}
                action={picking ? "playPause" : "shapePreviewMove"}
            >
                <button
                    type="button"
                    // The words say Preview or Stop, so no pressed state: a toggle's label stays put
                    // (APG button pattern)
                    data-playing={playing}
                    aria-disabled={refused || undefined}
                    onPointerDown={keepFocus}
                    onClick={() =>
                        refused ? undefined : runAction("shapePreviewMove")
                    }
                    className={clsx(
                        "rounded-4 hover:bg-text/10 flex min-h-24 items-center gap-4 px-4 py-2",
                        refused && "opacity-40",
                    )}
                    data-testid="shape-move-preview-play"
                >
                    {playing ? (
                        <StopIcon size={14} weight="fill" />
                    ) : (
                        <PlayIcon size={14} weight="fill" />
                    )}
                    <span>
                        {playing
                            ? tolgee.t("shapes.edit.preview.stop", "Stop")
                            : label}
                    </span>
                </button>
            </Tip>
            <Slider
                aria-label={tolgee.t(
                    "shapes.edit.preview.scrub",
                    "How far along the move",
                )}
                className={clsx("w-88", refused && "opacity-40")}
                disabled={refused}
                // Whole percents: an arrow key moves 1%, and screen readers hear "40% of the move"
                min={0}
                max={100}
                step={1}
                value={[Math.round((t ?? 0) * 100)]}
                aria-valuetext={tolgee.t(
                    "shapes.edit.preview.scrubValue",
                    "{percent}% of the move",
                    { percent: Math.round((t ?? 0) * 100) },
                )}
                // The slider needs its press, so focus goes to it: handed back once let go, so
                // Enter still places and Escape still discards
                onPointerUp={(e) => {
                    const focused = document.activeElement;
                    if (
                        focused instanceof HTMLElement &&
                        e.currentTarget.contains(focused)
                    )
                        focused.blur();
                }}
                onValueChange={([v]) => scrubMovePreview((v ?? 0) / 100)}
                data-testid="shape-move-preview-scrub"
            />
        </span>
    );
}
