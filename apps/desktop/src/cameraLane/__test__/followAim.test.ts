// @vitest-environment node
import { describe, expect, it } from "vitest";
import { pixelsToWorld } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { followAim } from "../followAim";

const field = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const at: [number, number] = [
    field.centerFrontPoint.xPixels + 100,
    field.centerFrontPoint.yPixels - 200,
];
const ground = pixelsToWorld(field, { x: at[0], y: at[1] });

describe("followAim", () => {
    it("puts a third-person camera behind a performer facing the front, looking at them", () => {
        const aim = followAim({ marcherId: 1, mode: "third" }, at, 0, field);
        // Facing the audience (+z): behind them is upfield
        expect(aim.position[2]).toBeLessThan(ground.z);
        expect(aim.position[0]).toBeCloseTo(ground.x, 6);
        expect(aim.target[0]).toBeCloseTo(ground.x, 6);
        expect(aim.target[2]).toBeCloseTo(ground.z, 6);
    });

    it("turns with the performer: facing side 2, the camera is on side 1", () => {
        const aim = followAim({ marcherId: 1, mode: "third" }, at, 90, field);
        expect(aim.position[0]).toBeLessThan(ground.x);
        expect(aim.position[2]).toBeCloseTo(ground.z, 6);
    });

    it("looks out of the performer's eyes the way they face", () => {
        const aim = followAim({ marcherId: 1, mode: "pov" }, at, 0, field);
        expect(
            Math.hypot(aim.position[0] - ground.x, aim.position[2] - ground.z),
        ).toBeLessThan(1);
        expect(aim.target[2]).toBeGreaterThan(aim.position[2]);
    });

    it("faces the front when the facing isn't known", () => {
        const aim = followAim({ marcherId: 1, mode: "third" }, at, null, field);
        expect(aim.position[2]).toBeLessThan(ground.z);
    });
});
