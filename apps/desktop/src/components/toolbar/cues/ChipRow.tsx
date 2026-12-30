/**
 * A cue tab's choices in one row, however narrow the window: those that don't fit fold into a
 * "More" chip, so the row never wraps (which would move the field) and none is out of sight
 * without a sign. When the choice in effect is in there, "More" shows its name instead. While
 * the chips count who has what (UI-35), "More" says how many have something folded into it.
 *
 * While a choice changes the picked cue instead of adding one (docs/timeline/ui.md, UI-30) the row
 * is outlined in the accent color and starts with `lead` ("Change to"), which takes its room
 * before the chips do.
 */
import {
    Fragment,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import * as Popover from "@radix-ui/react-popover";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import ToolbarSection from "../ToolbarSection";
import { chipsThatFit } from "./chipsThatFit";

export interface ChipRowItem {
    readonly key: string;
    /** Its name, as wide as the chip draws it */
    readonly label: ReactNode;
    /** Its chip in the row */
    readonly chip: ReactNode;
    /** How it's shown under More, when not as the same chip (a family shows all it holds) */
    readonly folded?: ReactNode;
    /** The name of what's in effect in it, or null */
    readonly on: string | null;
    /** How many have it on this count, while the chips count (UI-35); none otherwise */
    readonly count?: number;
}

export const CHIP_CLASS =
    "text-body focus-visible:ring-accent flex h-26 shrink-0 items-center gap-6 rounded-full px-10 whitespace-nowrap outline-hidden duration-150 ease-out focus-visible:ring-2";

/** The words before the chips (`lead`): the same in the row and in the ruler that measures it */
const LEAD_CLASS = "text-sub flex shrink-0 items-center px-4 whitespace-nowrap";
/** Between the lead and the first chip, in pixels (`gap-2`) */
const LEAD_GAP = 2;

export default function ChipRow({
    items,
    onMoreClosed,
    lead,
}: {
    items: readonly ChipRowItem[];
    onMoreClosed: () => void;
    /** Words before the chips while they change the picked cue ("Change to"), or undefined */
    lead?: string;
}) {
    const { t } = useTranslate();
    const outer = useRef<HTMLDivElement>(null);
    const ruler = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState<readonly boolean[]>([]);
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        const measure = () => {
            if (!outer.current || !ruler.current) return;
            const marks = [...ruler.current.children] as HTMLElement[];
            const leadWidth = marks
                .filter((el) => el.dataset.lead !== undefined)
                .reduce(
                    (sum, el) =>
                        sum + el.getBoundingClientRect().width + LEAD_GAP,
                    0,
                );
            const room = outer.current.clientWidth;
            const next = chipsThatFit(
                marks
                    .filter((el) => el.dataset.lead === undefined)
                    .map((el) => el.getBoundingClientRect().width),
                // Not laid out yet stays 0 (`chipsThatFit` then shows them all)
                room === 0 ? 0 : Math.max(1, room - leadWidth),
            );
            // The same answer again draws nothing again
            setFit((last) => (last.join() === next.join() ? last : next));
        };
        measure();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        if (outer.current) observer.observe(outer.current);
        return () => observer.disconnect();
    }, [items, lead]);
    const inRow = items.filter((_, i) => fit[i] !== false);
    const rest = items.filter((_, i) => fit[i] === false);
    const on = rest.find((item) => item.on !== null)?.on ?? null;
    // Everyone with something that is folded away: opening More shows each chip's own number
    const folded = rest.reduce((sum, item) => sum + (item.count ?? 0), 0);
    return (
        <div ref={outer} className="min-w-0">
            <ToolbarSection
                aria-label={t("toolbar.cues.choicesLabel")}
                data-changing={lead !== undefined || undefined}
                // Touch: the same gaps and one line, as the ruler below measures
                className={clsx(
                    "touch:flex-nowrap touch:gap-2 gap-2 px-6",
                    lead !== undefined && "border-accent",
                )}
            >
                {lead !== undefined && (
                    <span
                        data-testid="cue-change-to"
                        className={clsx(LEAD_CLASS, "text-accent")}
                    >
                        {lead}
                    </span>
                )}
                {inRow.map((item) => (
                    <Fragment key={item.key}>{item.chip}</Fragment>
                ))}
                {rest.length > 0 && (
                    <Popover.Root
                        open={open}
                        onOpenChange={(next) => {
                            setOpen(next);
                            if (!next) onMoreClosed();
                        }}
                    >
                        <Popover.Trigger
                            data-testid="cue-more"
                            aria-label={
                                folded > 0
                                    ? t("toolbar.cues.moreCount", {
                                          name: on ?? t("toolbar.cues.more"),
                                          count: folded,
                                      })
                                    : undefined
                            }
                            className={clsx(
                                CHIP_CLASS,
                                "max-w-112",
                                on
                                    ? "bg-accent/15 text-accent"
                                    : "hover:bg-text/10",
                            )}
                        >
                            <span className="truncate">
                                {on ?? t("toolbar.cues.more")}
                            </span>
                            {folded > 0 && (
                                <span
                                    aria-hidden
                                    data-testid="cue-more-count"
                                    className="text-text-subtitle shrink-0 font-medium tabular-nums"
                                >
                                    {folded}
                                </span>
                            )}
                            <CaretDownIcon size={12} className="shrink-0" />
                        </Popover.Trigger>
                        <Popover.Portal>
                            <Popover.Content
                                sideOffset={8}
                                align="start"
                                collisionPadding={8}
                                data-testid="cue-more-panel"
                                className={clsx(
                                    POPOVER_CLASS,
                                    "z-50 flex max-h-[var(--radix-popover-content-available-height)] w-400 flex-wrap items-center gap-4 overflow-y-auto",
                                )}
                                onClick={(e) => {
                                    // Choosing one is done; the space between them isn't a choice
                                    if (
                                        (e.target as HTMLElement).closest(
                                            "button",
                                        )
                                    ) {
                                        setOpen(false);
                                        onMoreClosed();
                                    }
                                }}
                            >
                                {rest.map((item) => (
                                    <Fragment key={item.key}>
                                        {item.folded ?? item.chip}
                                    </Fragment>
                                ))}
                            </Popover.Content>
                        </Popover.Portal>
                    </Popover.Root>
                )}
            </ToolbarSection>
            {/* Every chip's width, whether it's drawn or folded away; also what makes the row as
                wide as all of them when there's room */}
            <div
                ref={ruler}
                aria-hidden
                className="pointer-events-none invisible flex h-0 gap-2 overflow-hidden border-x px-6"
            >
                {lead !== undefined && (
                    <span data-lead className={LEAD_CLASS}>
                        {lead}
                    </span>
                )}
                {items.map((item) => (
                    <span key={item.key} className={CHIP_CLASS}>
                        {item.label}
                    </span>
                ))}
            </div>
        </div>
    );
}
