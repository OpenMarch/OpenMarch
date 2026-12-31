import { useEffect, useRef } from "react";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { pickSubject, stopPicking, usePickStore } from "../tool/pickByHand";
import { useShapeToolStore } from "../tool/shapeToolStore";
import { clickOnMarcher } from "./boxClick";
import {
    savingBoxAt,
    setInsideBox,
    useBoxSelectionStore,
    useSavingBoxStore,
} from "./boxSelectionStore";
import type { PlacedBox } from "./placedBox";
import {
    placedBoxesAt,
    usePlacedBoxStore,
    usePlacedBoxBeat,
} from "./placedBoxStore";

/** Selects `ids` on the field, through its editor, which writes the app's selection */
export function selectOnField(ids: readonly number[]): void {
    activeFieldEditor()?.select(ids);
}

const boxesNow = (): PlacedBox[] =>
    placedBoxesAt(displayedBeat(useTimelineSelectionStore.getState()));

/** The placed box on the field that `marcherId` is a member of, if any */
const memberBox = (
    marcherId: number,
    boxes: readonly PlacedBox[] = boxesNow(),
): PlacedBox | undefined =>
    boxes.find((b) => b.recipe.members.some((m) => m.marcherId === marcherId));

/**
 * The placed box a press on `marcherId` takes whole, if any. A shape a follow-the-leader trail's
 * line stands in at its end is left out: a click there picks the marcher (#1101), and Select shape
 * in the inspector selects the shape.
 */
const boxOf = (marcherId: number): PlacedBox | undefined => {
    const { trailEnds } = usePlacedBoxStore.getState();
    return memberBox(
        marcherId,
        boxesNow().filter((b) => !trailEnds.has(b.recipe.id)),
    );
};

/**
 * The selection a press on marcher `hit` makes when placed boxes are on the field
 * (`FieldEditorPorts.pressSelection`), Figma-style (07-placed-boxes.md, `clickOnMarcher`): a
 * member selects its whole box, Shift adds or removes a whole box, and inside a box (after a
 * double click) Shift toggles one marcher. A press that reaches inside ($mod, `reachInside`) goes
 * inside the box and is then a press inside it: the editor picks the marcher. Null leaves the
 * press to the editor's rules. Also keeps which box you're inside. Off when the View tab's Shapes
 * setting is Off, during playback and while the Shape tool is open (`useBoxSelection` says so).
 */
export function boxPressSelection(
    hit: number,
    shift: boolean,
    selection: readonly number[],
    reachInside = false,
): readonly number[] | null {
    const state = useBoxSelectionStore.getState();
    if (!state.enabled) return null;
    const box = boxOf(hit) ?? null;
    const selected = new Set(selection);
    const out = clickOnMarcher({
        marcherId: hit,
        shift,
        reachInside,
        selected,
        box: box && {
            id: box.recipe.id,
            members: box.recipe.members.map((m) => m.marcherId),
        },
        inside: state.inside,
    });
    setInsideBox(out.inside);
    // A click on a member of a box selected whole keeps the box, where the editor's rule would
    // narrow the selection to that marcher (a drag moves the box either way)
    if (!out.select && box && out.inside === null && !shift) {
        const members = box.recipe.members.map((m) => m.marcherId);
        if (members.every((id) => selected.has(id))) return [...selection];
    }
    return out.select;
}

/**
 * Whether a press on marcher `hit` can reach inside ($mod, `FieldEditorPorts.reachesInside`): it's
 * a member of a placed box on the field while box selection is on, and you're not inside that box
 * already, where a click picks one marcher anyway and $mod stays `constrain`
 */
export function canReachInside(hit: number): boolean {
    const { enabled, inside } = useBoxSelectionStore.getState();
    if (!enabled) return false;
    const box = boxOf(hit);
    return box !== undefined && box.recipe.id !== inside;
}

/**
 * Goes inside the box `marcherId` is in, selecting just that marcher. A trail-end shape counts:
 * selected whole with Select shape, it's entered like any other.
 */
export function enterBox(marcherId: number): void {
    if (!useBoxSelectionStore.getState().enabled) return;
    const box = memberBox(marcherId);
    if (!box) return;
    selectOnField([marcherId]);
    setInsideBox(box.recipe.id);
}

/** Leaves the box you're inside, selecting it whole again */
export function leaveBox(): void {
    const { inside } = useBoxSelectionStore.getState();
    const box = boxesNow().find((b) => b.recipe.id === inside);
    if (box) selectOnField(box.recipe.members.map((m) => m.marcherId));
    setInsideBox(null);
}

/**
 * Placed boxes in the field's selection: whether a click selects a whole box (on unless the View
 * tab's Shapes setting is Off, during playback or while the Shape tool is open), and
 * `useBoxSelectionStore.selected`, the box whose members are exactly the selection. You leave the
 * box you're inside when the selection leaves it (a click on the empty field, Escape).
 */
export function useBoxSelection({ isPlaying }: { isPlaying: boolean }): void {
    const mode = useUiSettingsStore((s) => s.uiSettings.shapes ?? "selected");
    const toolOpen = useShapeToolStore((s) => s.tool !== null);
    const enabled = mode !== "off" && !isPlaying && !toolOpen;
    useEffect(() => {
        useBoxSelectionStore.setState({ enabled });
    }, [enabled]);

    // A double-click on a member as a menu entry (tablet 1.5): the field's menu, opened on a member
    // of the box selected whole, goes inside at that marcher
    const boxSelected = useBoxSelectionStore((s) => s.selected !== null);
    useActionHandler(
        "shapeEnterBox",
        (args) => {
            const box = useBoxSelectionStore.getState().selected;
            const marcherId = args?.marcherId;
            if (
                box &&
                typeof marcherId === "number" &&
                box.recipe.members.some((m) => m.marcherId === marcherId)
            )
                enterBox(marcherId);
        },
        { enabled: enabled && boxSelected },
    );

    // The box selected as a whole: its members are exactly the selection
    const selected = useSelectedMarchers()?.selectedMarchers;
    const recipes = usePlacedBoxStore((s) => s.recipes);
    const version = useTimelineResolverStore((s) => s.version);
    const beat = usePlacedBoxBeat();
    const ends = usePlacedBoxStore((s) => s.ends);
    const saving = useSavingBoxStore((s) => savingBoxAt(s, beat));
    // Read again when picking by hand ends: a shape only kept for it is let go
    const picking = usePickStore((s) => s.session !== null);
    const lastBeat = useRef(beat);
    useEffect(() => {
        // Picking on a placed shape is about this page's move: another page ends it, so its pairs
        // can't be saved onto that page's move
        const pageChanged = lastBeat.current !== beat;
        lastBeat.current = beat;
        if (pageChanged && pickSubject()?.about === "placed") stopPicking();
        const ids = new Set((selected ?? []).map((m) => m.id));
        const boxes = enabled ? placedBoxesAt(beat, recipes) : [];
        const exactly = (b: PlacedBox) =>
            b.recipe.members.length === ids.size &&
            b.recipe.members.every((m) => ids.has(m.marcherId));
        // Until its save is read back, a box being saved is selected as it will be: the positions
        // and recipes read back in between don't agree, and would drop or move it back
        // Picking who goes where by hand on it too (09-who-goes-where.md): a pair taken back is
        // the show's undo, read back the same way, and dropping the shape for that moment would
        // end picking. It's kept while its members are still exactly the selection
        const held =
            enabled && pickSubject()?.about === "placed"
                ? useBoxSelectionStore.getState().selected
                : null;
        const box =
            (enabled && saving && exactly(saving) ? saving : null) ??
            boxes.find(exactly) ??
            (held && exactly(held) ? held : null);
        // Inside a box until the selection leaves it
        const { inside } = useBoxSelectionStore.getState();
        const insideBox = boxes.find((b) => b.recipe.id === inside);
        const stillInside =
            insideBox !== undefined &&
            ids.size > 0 &&
            [...ids].every((id) =>
                insideBox.recipe.members.some((m) => m.marcherId === id),
            );
        useBoxSelectionStore.setState({
            selected: box,
            ...(stillInside ? {} : { inside: null }),
        });
    }, [enabled, selected, recipes, ends, version, beat, saving, picking]);
}
