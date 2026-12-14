import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { QuarterTurns } from "./three/fieldView";

/**
 * How the editor's field is turned on screen, in quarter turns clockwise (`UiSettings.fieldViewTurns`):
 * 0 seen from the audience, 2 from the performers facing the front (the front sideline at the top,
 * side 1 on the right, as `fieldViewFrom.ts` turns exports), 1 from the side 2 end and 3 from the
 * side 1 end. Labels, coordinates and readouts keep naming the field as it is, whatever the turn.
 */
export const useFieldViewTurns = (): QuarterTurns =>
    useUiSettingsStore((s) => s.uiSettings.fieldViewTurns ?? 0);

const turnsNow = (): QuarterTurns =>
    useUiSettingsStore.getState().uiSettings.fieldViewTurns ?? 0;

/** Turns the field to `turns` quarter turns clockwise (`setViewTurn` moves the view). */
export function setFieldViewTurns(turns: number): void {
    const next = (((Math.round(turns) % 4) + 4) % 4) as QuarterTurns;
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    if ((uiSettings.fieldViewTurns ?? 0) === next) return;
    setUiSettings({ ...uiSettings, fieldViewTurns: next });
}

/** A quarter turn clockwise, or back with `-1`. */
export const rotateFieldView = (by: 1 | -1): void =>
    setFieldViewTurns(turnsNow() + by);

/** Seen from the performers' side, or back to the audience's from any other turn. */
export const toggleFieldViewFromPerformers = (): void =>
    setFieldViewTurns(turnsNow() === 2 ? 0 : 2);

/** Where the field is seen from at each turn, as the rotate button's tooltip names it. */
export const VIEW_FROM_KEYS: Record<QuarterTurns, string> = {
    0: "fieldDisplay.seenFrom.audience",
    1: "fieldDisplay.seenFrom.side2",
    2: "fieldDisplay.seenFrom.performers",
    3: "fieldDisplay.seenFrom.side1",
};

/**
 * The field view's actions: View from performers (ticked while the field is turned half a turn)
 * and Rotate field view clockwise and counterclockwise. The palette, the View menu and the zoom
 * box's rotate button run them. Registered by the field.
 */
export function useFieldViewTurnActions(): void {
    const turns = useFieldViewTurns();
    useActionHandler("toggleFieldViewFrom", toggleFieldViewFromPerformers, {
        checked: turns === 2,
    });
    useActionHandler("rotateFieldViewClockwise", () => rotateFieldView(1));
    useActionHandler("rotateFieldViewCounterclockwise", () =>
        rotateFieldView(-1),
    );
}
