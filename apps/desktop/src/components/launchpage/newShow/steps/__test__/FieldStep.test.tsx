import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { indoorFloorOf } from "@/global/classes/fieldTemplates/indoorFloors";
import type { NewShowFieldData } from "../../../newShowTypes";
import FieldStep from "../FieldStep";

vi.mock("@/components/field/FieldPreview", () => ({ default: () => null }));
vi.mock("@/components/field/FieldPropertiesSelector", () => ({
    default: () => null,
}));
vi.mock("@/components/field/IndoorFloorPicker", () => ({
    default: () => null,
    useFloorImage: () => null,
}));
vi.mock("../EnsembleStep", () => ({ ActivityPicker: () => null }));

describe("FieldStep with a drill's indoor floor", () => {
    const art = new Uint8Array([1, 2, 3]);
    /** Not the activity's default floor */
    const floor: NewShowFieldData = {
        template: FieldPropertiesTemplates.INDOOR_50x80_6to5,
        isCustom: false,
        image: art,
    };
    const leaveAndReturn = (start: NewShowFieldData) => {
        let field = start;
        const step = (activity: string) => (
            <FieldStep
                ensemble={{ activity }}
                field={field}
                onChange={(next) => (field = next)}
                drillFloor={floor}
            />
        );
        const { rerender } = render(step("Winter Guard"));
        rerender(step("Marching Band"));
        expect(indoorFloorOf(field.template)).toBeNull();
        expect(field.image).toBeNull();
        rerender(step("Winter Guard"));
        return field;
    };

    it("puts the floor and its art back when the activity leaves it and comes back to one", () => {
        const field = leaveAndReturn(floor);
        expect(field.template).toBe(floor.template);
        expect(field.image).toBe(art);
    });

    it("doesn't put back art the user took off", () => {
        const field = leaveAndReturn({ ...floor, image: null });
        expect(field.template).toBe(floor.template);
        expect(field.image).toBeNull();
    });
});
