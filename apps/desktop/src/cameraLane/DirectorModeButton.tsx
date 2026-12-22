import { FilmSlateIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { Tip } from "@/components/ui/Tip";
import { cameraLaneAvailable } from "./available";
import { useDirectorModeStore } from "./directorModeStore";

/**
 * Preview's Director Mode switch (fork #1519), beside the 3D View button: camera work on or off.
 * Only where the camera lane is offered (dev and lab builds).
 */
export default function DirectorModeButton() {
    const { t } = useTranslate();
    const on = useDirectorModeStore((s) => s.on);
    const toggle = useDirectorModeStore((s) => s.toggle);
    if (!cameraLaneAvailable()) return null;
    return (
        <Tip label={t("cameraLane.director.modeHint")} side="bottom">
            <button
                type="button"
                aria-pressed={on}
                data-testid="director-mode"
                onClick={toggle}
                className={clsx(
                    "focus-visible:ring-accent flex items-center gap-4 rounded-full border px-10 py-4 outline-hidden duration-150 ease-out focus-visible:ring-2",
                    on
                        ? "bg-accent border-accent text-text-invert"
                        : "bg-fg-1 border-stroke text-text-subtitle hover:text-accent",
                )}
            >
                <FilmSlateIcon size={14} weight={on ? "fill" : "regular"} />
                <span className="text-sub">
                    {t("cameraLane.director.mode")}
                </span>
            </button>
        </Tip>
    );
}
