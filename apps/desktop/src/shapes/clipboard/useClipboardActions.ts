import tolgee from "@/global/singletons/Tolgee";
import { useIsPlaying } from "@/context/IsPlayingContext";
import {
    useActionHandler,
    useActionHandlerGroup,
} from "@/shortcuts/useActionHandler";
import { useEditorReadiness } from "@/shortcuts/handlers/useEditorReadiness";
import { useShapeShown } from "../tool/shapeToolStore";
import {
    copyFormation,
    pasteFormation,
    reopenPaste,
    switchPasteMode,
} from "./copyPaste";
import { pasteModeOf, useOpenPasteMode } from "./pasteModeStore";
import {
    clearPicture,
    setPasteAs,
    useCopiedPictureStore,
} from "./pictureStore";
import { useQuery } from "@tanstack/react-query";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { pictureSummary } from "./picture";

/**
 * Copy, Paste, Paste exactly (#961) and Paste mirrored, for their keys, the field's menu and the command palette
 * alike. Each needs marchers or props selected (a locked item takes no spot), and no shape open and
 * showing:
 * that one is placed or discarded first. The pastes also need something copied. Unavailable,
 * their keys are left alone, so Ctrl/Cmd+C and V keep working on text.
 *
 * While a paste is open and showing, the three pastes switch it to their mode instead (owner
 * 2026-11-25): Ctrl/Cmd+V starts pasting, and any paste's key or button picks how.
 *
 * The pastes are off while the show plays (#1550, owner decision), as holds, cues, paths and
 * splits are: pause first. A paste opened before playing waits out of sight until it stops (#416)
 * and comes back as it was; only a new one is refused.
 */
export function useClipboardActions(): void {
    const { ready, selectedEditable } = useEditorReadiness();
    const shapeShown = useShapeShown();
    const copied = useCopiedPictureStore((s) => s.picture !== null);
    const selected = ready && !shapeShown && selectedEditable.length > 0;
    const ids = () => selectedEditable.map((m) => m.id);
    // Why they're greyed out, for the palette and the field menu's ?
    const openShape = () =>
        shapeShown
            ? tolgee.t(
                  "shapes.clipboard.reasonOpenShape",
                  "Place or discard the open shape first",
              )
            : undefined;
    const noSelection = selectedEditable.length === 0;
    useActionHandler("copyFormation", () => void copyFormation(ids()), {
        enabled: selected,
        ignoreRepeat: true,
        disabledReason: () =>
            !ready
                ? undefined
                : (openShape() ??
                  (noSelection
                      ? tolgee.t(
                            "shapes.clipboard.reasonSelectToCopy",
                            "Select marchers to copy them",
                        )
                      : undefined)),
    });
    // The open paste's mode, while it's showing
    const openMode = useOpenPasteMode();
    const pasting = ready && shapeShown && openMode !== null && copied;
    const isPlaying = useIsPlaying()?.isPlaying ?? false;
    useActionHandlerGroup(
        ["pasteFormation", "pasteFormationInPlace", "pasteMirrored"],
        (id) => {
            if (pasting) {
                switchPasteMode(pasteModeOf(id));
                return;
            }
            void pasteFormation(ids(), {
                inPlace: id === "pasteFormationInPlace",
                mirrored: id === "pasteMirrored",
            });
        },
        {
            enabled: !isPlaying && ((selected && copied) || pasting),
            ignoreRepeat: true,
            disabledReason: () =>
                !ready
                    ? undefined
                    : isPlaying
                      ? tolgee.t(
                            "shapes.clipboard.reasonPlaying",
                            "Pause to paste",
                        )
                      : (openShape() ??
                        (!copied
                            ? tolgee.t(
                                  "shapes.clipboard.reasonNothingCopied",
                                  "Copy marchers first",
                              )
                            : noSelection
                              ? tolgee.t(
                                    "shapes.clipboard.reasonSelectToPaste",
                                    "Select the marchers to paste onto",
                                )
                              : undefined)),
        },
    );
    // Empty the clipboard (the Clipboard card's Clear)
    useActionHandler("clearClipboard", clearPicture, {
        enabled: ready && copied,
        ignoreRepeat: true,
        disabledReason: () =>
            ready && !copied
                ? tolgee.t("shapes.clipboard.reasonEmpty", "Nothing is copied")
                : undefined,
    });
    // A copied shape pastes as the shape or as its exact positions (the Clipboard card's switch)
    const picture = useCopiedPictureStore((s) => s.picture);
    const asPositions = useCopiedPictureStore((s) => s.pasteAs === "positions");
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const stepPx = fieldProperties?.pixelsPerStep;
    const shapeCopied =
        !!picture &&
        !!stepPx &&
        pictureSummary(picture, stepPx).type === "shape";
    useActionHandler(
        "pasteAsPositions",
        () => {
            setPasteAs(asPositions ? "shape" : "positions");
            // An open paste shows the switch at once
            reopenPaste();
        },
        {
            // Switching reopens an open paste, which waits like any other paste
            enabled: ready && shapeCopied && !isPlaying,
            ignoreRepeat: true,
            disabledReason: () =>
                !ready
                    ? undefined
                    : isPlaying
                      ? tolgee.t(
                            "shapes.clipboard.reasonPlaying",
                            "Pause to paste",
                        )
                      : !picture
                        ? tolgee.t(
                              "shapes.clipboard.reasonNothingCopied",
                              "Copy marchers first",
                          )
                        : !shapeCopied
                          ? tolgee.t(
                                "shapes.clipboard.reasonNotAShape",
                                "Copy a whole shape first",
                            )
                          : undefined,
            // Names what it does now: the way back once positions are picked
            label: asPositions
                ? tolgee.t("actions.edit.pasteAsShape")
                : undefined,
        },
    );
}
