import { PenNibIcon, ScribbleIcon } from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import { runAction } from "@/shortcuts/registry";
import { IconButton } from "@/shapes/editor/EditorBarParts";
import { useDrawWith } from "./drawWith";

/**
 * Pen | Pencil, the one choice for how a path, a trail or a Line shape is drawn (remembered), as
 * icons named in their tooltips: the path pen's drawing bar and the Line and Curve tools' hint
 * show the same two buttons, which run the same commands.
 */
export function DrawWithButtons({
    pencilTip,
}: {
    /** The Pencil's tooltip where the drawing has more to say (a shape closes round) */
    pencilTip?: string;
} = {}) {
    const drawWith = useDrawWith();
    return (
        <span
            className="flex items-center gap-2"
            role="group"
            aria-label={tolgee.t("draw.with", "How to draw")}
            data-testid="draw-with"
        >
            <IconButton
                label={tolgee.t("draw.penTip", "Pen: click to place points")}
                action="drawWithPen"
                pressed={drawWith === "pen"}
                onClick={() => runAction("drawWithPen")}
                testId="draw-with-pen"
            >
                <PenNibIcon size={14} />
            </IconButton>
            <IconButton
                label={
                    pencilTip ??
                    tolgee.t(
                        "draw.pencilTip",
                        "Pencil: drag to draw freehand. It becomes smooth points you can still edit",
                    )
                }
                action="drawWithPencil"
                pressed={drawWith === "pencil"}
                onClick={() => runAction("drawWithPencil")}
                testId="draw-with-pencil"
            >
                <ScribbleIcon size={14} />
            </IconButton>
        </span>
    );
}
