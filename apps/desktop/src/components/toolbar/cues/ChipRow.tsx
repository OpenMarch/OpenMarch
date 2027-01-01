/**
 * A cue tab's choices in one row, however narrow the window: those that fit, so the row never
 * wraps (which would move the field). The ones that don't fit aren't drawn: the "More…" button
 * after the row opens the add menu, which lists everything the selected can do there
 * (docs/timeline/ui.md, UI-41), so none is out of reach and the row has one "More", not two.
 *
 * A chip always adds a cue at the playhead (UI-40): the picked cue is changed from its own
 * settings line.
 */
import {
    Fragment,
    useLayoutEffect,
    useRef,
    useState,
    type ReactNode,
} from "react";
import { useTranslate } from "@tolgee/react";
import ToolbarSection from "../ToolbarSection";
import { chipsThatFit } from "./chipsThatFit";

export interface ChipRowItem {
    readonly key: string;
    /** Its name, as wide as the chip draws it */
    readonly label: ReactNode;
    /** Its chip in the row */
    readonly chip: ReactNode;
}

export const CHIP_CLASS =
    "text-body focus-visible:ring-accent flex h-26 shrink-0 items-center gap-6 rounded-full px-10 whitespace-nowrap outline-hidden duration-150 ease-out focus-visible:ring-2";

export default function ChipRow({ items }: { items: readonly ChipRowItem[] }) {
    const { t } = useTranslate();
    const outer = useRef<HTMLDivElement>(null);
    const ruler = useRef<HTMLDivElement>(null);
    const [fit, setFit] = useState<readonly boolean[]>([]);
    useLayoutEffect(() => {
        const measure = () => {
            if (!outer.current || !ruler.current) return;
            const marks = [...ruler.current.children] as HTMLElement[];
            const next = chipsThatFit(
                marks.map((el) => el.getBoundingClientRect().width),
                // Not laid out yet stays 0 (`chipsThatFit` then shows them all)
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
    return (
        <div
            ref={outer}
            className="min-w-0 flex-1"
            data-testid="cue-chips"
            // How many chips the row has no room for: they are in More's menu
            data-folded={items.length - inRow.length}
        >
            {inRow.length > 0 && (
                <ToolbarSection
                    aria-label={t("toolbar.cues.choicesLabel")}
                    // Touch: the same gaps and one line, as the ruler below measures
                    className="touch:flex-nowrap touch:gap-2 gap-2 px-6"
                >
                    {inRow.map((item) => (
                        <Fragment key={item.key}>{item.chip}</Fragment>
                    ))}
                </ToolbarSection>
            )}
            {/* Every chip's width, whether it's drawn or not */}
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
