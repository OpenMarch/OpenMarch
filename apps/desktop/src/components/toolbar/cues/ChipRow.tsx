/**
 * A cue tab's choices in one row, however narrow the window: those that don't fit fold into a
 * "More" chip, so the row never wraps (which would move the field) and none is out of sight
 * without a sign. When the choice in effect is in there, "More" shows its name instead.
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
}

export const CHIP_CLASS =
    "text-body focus-visible:ring-accent flex h-26 shrink-0 items-center gap-6 rounded-full px-10 whitespace-nowrap outline-hidden duration-150 ease-out focus-visible:ring-2";

export default function ChipRow({
    items,
    onMoreClosed,
}: {
    items: readonly ChipRowItem[];
    onMoreClosed: () => void;
}) {
    const { t } = useTranslate();
    const outer = useRef<HTMLDivElement>(null);
    const ruler = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState<readonly boolean[]>([]);
    const [open, setOpen] = useState(false);
    useLayoutEffect(() => {
        const measure = () => {
            if (!outer.current || !ruler.current) return;
            const next = chipsThatFit(
                [...ruler.current.children].map(
                    (el) => el.getBoundingClientRect().width,
                ),
                outer.current.clientWidth,
            );
            // The same answer again draws nothing again
            setFit((last) => (last.join() === next.join() ? last : next));
        };
        measure();
        if (typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(measure);
        if (outer.current) observer.observe(outer.current);
        return () => observer.disconnect();
    }, [items]);
    const inRow = items.filter((_, i) => fit[i] !== false);
    const rest = items.filter((_, i) => fit[i] === false);
    const on = rest.find((item) => item.on !== null)?.on ?? null;
    return (
        <div ref={outer} className="min-w-0">
            <ToolbarSection
                aria-label={t("toolbar.cues.choicesLabel")}
                className="gap-2 px-6"
            >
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
                {items.map((item) => (
                    <span key={item.key} className={CHIP_CLASS}>
                        {item.label}
                    </span>
                ))}
            </div>
        </div>
    );
}
