/** A performer's small picture and drill number, to pick them by. */
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import type { HairStyle } from "@/view3d/core/marchers/hair";
import { usePortrait } from "./portraits";

export function PerformerTile({
    style,
    hair,
    skin,
    label,
    on,
    marked = false,
    onClick,
}: {
    style: HairStyle;
    hair: number;
    skin: number;
    label: string;
    on: boolean;
    /** Something was picked for them by hand: a dot. */
    marked?: boolean;
    onClick: (event: React.MouseEvent) => void;
}) {
    const { t } = useTranslate();
    const src = usePortrait(style, hair, skin);
    return (
        <button
            type="button"
            aria-pressed={on}
            aria-label={
                marked ? t("view3d.people.edited", { name: label }) : label
            }
            title={label}
            onClick={onClick}
            className={clsx(
                "rounded-4 bg-text/5 hover:bg-text/10 focus-visible:ring-accent relative flex min-w-0 flex-col items-center overflow-hidden border pb-2 outline-hidden focus-visible:ring-2",
                on ? "border-accent bg-accent/15" : "border-transparent",
            )}
        >
            {src ? (
                <img src={src} alt="" className="aspect-square w-full" />
            ) : (
                <span className="aspect-square w-full" />
            )}
            <span className="text-sub w-full truncate px-2">{label}</span>
            {marked && (
                <span
                    aria-hidden
                    className="bg-accent absolute top-4 right-4 size-6 rounded-full"
                />
            )}
        </button>
    );
}
