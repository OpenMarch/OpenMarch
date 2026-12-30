import { afterEach, describe, expect, it } from "vitest";
import { setActiveFieldEditor } from "@/field/editor/activeFieldEditor";
import { FieldEditor } from "@/field/editor/fieldEditor";
import { flipAround } from "../useAlignmentActionHandlers";

const SPOTS = [
    { marcher_id: 1, x: 100, y: 100 },
    { marcher_id: 2, x: 200, y: 100 },
    { marcher_id: 3, x: 500, y: 300 },
    { marcher_id: 4, x: 600, y: 300 },
];

/** The field with those marchers, `ids` selected and the left side remembered (#1314) */
function setup(ids: readonly number[]) {
    let selected = ids;
    const editor = new FieldEditor(
        {
            selection: { get: () => selected, set: () => {} },
            marchers: () => ({
                ids: SPOTS.map((p) => p.marcher_id),
                positions: Float64Array.from(SPOTS.flatMap((p) => [p.x, p.y])),
            }),
            zoom: () => 1,
            canSelect: () => true,
            showPositions: () => {},
            drop: () => Promise.resolve("saved"),
        },
        { pivotStart: { get: () => "w", set: () => {} } },
    );
    const select = (next: readonly number[]) => {
        selected = next;
        editor.selectionChanged();
    };
    select(ids);
    setActiveFieldEditor(editor);
    return { editor, select };
}

describe("flipAround", () => {
    afterEach(() => setActiveFieldEditor(null));

    it("flips about the pivot shown and pins it there once the flip is written", () => {
        const { editor } = setup([1, 2]);
        const { around, pin } = flipAround(SPOTS.slice(0, 2));
        expect(around).toEqual({ x: 100, y: 100 });
        pin();
        expect(editor.selectionPivot()).toMatchObject({
            at: { x: 100, y: 100 },
            key: null,
        });
    });

    it("pins nothing on the next page when the page changed while the flip was being written", () => {
        const { editor } = setup([1, 2]);
        const { pin } = flipAround(SPOTS.slice(0, 2));
        editor.pageChanged();
        pin();
        expect(editor.selectionPivot()?.key).toBe("w");
    });

    it("pins nothing on a selection made, or a pivot picked, while the flip was being written", () => {
        const { editor, select } = setup([1, 2]);
        const first = flipAround(SPOTS.slice(0, 2));
        select([3, 4]);
        first.pin();
        expect(editor.selectionPivot()).toMatchObject({
            at: { x: 500, y: 300 },
            key: "w",
        });
        const second = flipAround(SPOTS.slice(2));
        editor.setSelectionPivot("e");
        second.pin();
        expect(editor.selectionPivot()?.key).toBe("e");
    });
});
