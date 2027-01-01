import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import {
    useFieldSelectToolStore,
    useShowsSelectTool,
} from "@/field/fieldSelectTool";
import tolgee from "@/global/singletons/Tolgee";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useSelectBy } from "@/selection/useSelectBy";
import { useSelectByPaletteSource } from "@/selection/useSelectByPaletteSource";
import { useActionHandler } from "../useActionHandler";
import { useEditorReadiness } from "./useEditorReadiness";

export function useCursorActionHandlers() {
    const { ready } = useEditorReadiness();
    const showsSelectTool = useShowsSelectTool();
    const selectedMarchersContext = useSelectedMarchers();
    const setSelectedMarchers =
        selectedMarchersContext?.setSelectedMarchers ?? (() => {});

    // Not gated on `ready`: deselecting must work even while page data is loading
    useActionHandler("cancelAlignmentUpdates", () => {
        // Drawing a prop (C2.1): Escape turns the prop tool off, and nothing else
        const propTool = useItemDrawingStore.getState();
        if (propTool.drawingMode) {
            propTool.resetDrawingState();
            return;
        }
        // A cue picked in Animate: Escape is done with it, as its line's Done is (UI-41). The
        // selection stays; a second Escape clears that
        const cues = useCueSelectionStore.getState();
        if (cues.cueId !== null) {
            cues.pick(null);
            return;
        }
        // Deselect all marchers
        setSelectedMarchers([]);
    });

    useActionHandler(
        "selectAllMarchers",
        () => {
            // The field selects through its editor
            activeFieldEditor()?.selectAll();
        },
        { enabled: ready },
    );

    // Everyone in the selected performers' sections, through the Select tab's own selecting:
    // `add` (Shift, or Add on a tablet, in the field menu) adds them to the selection
    const selectBy = useSelectBy();
    const anySelected =
        (selectedMarchersContext?.selectedMarchers.length ?? 0) > 0;
    useActionHandler(
        "selectSameSection",
        (args) =>
            selectBy.selectIds(selectBy.sameSectionIds(), args?.add === true),
        {
            enabled: ready && anySelected,
            disabledReason: anySelected
                ? undefined
                : tolgee.t("actions.select.sameSectionNone"),
        },
    );

    // A whole section, family or tag, the one `args` names, as the Select tab picks it: `add`
    // (Shift, or Add on a tablet) adds it to the selection. The palette lists each group
    useActionHandler(
        "selectSection",
        (args) => {
            if (typeof args?.section === "string")
                selectBy.selectSection(args.section, args.add === true);
        },
        { enabled: ready },
    );
    useActionHandler(
        "selectFamily",
        (args) => {
            if (typeof args?.family === "string")
                selectBy.selectFamily(args.family, args.add === true);
        },
        { enabled: ready },
    );
    useActionHandler(
        "selectTag",
        (args) => {
            if (typeof args?.tag === "number")
                selectBy.selectTag(args.tag, args.add === true);
        },
        { enabled: ready && selectBy.tagsKnown },
    );
    useSelectByPaletteSource(selectBy);

    // Box to Lasso, or back, as the field's Select bar does. The palette names the tool it picks.
    // Not in the touch layout, which hides the bar: there the pill's drag modes pick
    useActionHandler(
        "toggleLassoSelect",
        () => useFieldSelectToolStore.getState().toggle(),
        {
            label: () =>
                useFieldSelectToolStore.getState().tool === "lasso"
                    ? tolgee.t("actions.select.useBox")
                    : tolgee.t("actions.select.useLasso"),
        },
        showsSelectTool,
    );
}
