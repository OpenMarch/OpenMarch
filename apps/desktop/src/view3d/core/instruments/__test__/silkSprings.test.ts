// @vitest-environment node
import { expect, it } from "vitest";
import { SWING_FLAG } from "../guard";
import { SilkSprings, type SilkReader } from "../silkSprings";

it.each([1, 0.9, 1.1])(
    "finds either grip on a swing pole with frame scale %s",
    (scale) => {
        const springs = new SilkSprings();
        const ends = new Float64Array(springs.nodes * 3);
        const { fly, header, pole, butt } = SWING_FLAG;
        const cloth = {
            fly,
            header,
            bare: pole - header,
            arms: true,
            body: 1.758,
        };
        // The pole frame can shrink between baked poses. A hand beyond the
        // butt is free even if it lies on the line of the pole.
        const top = 2.4;
        const grip = top - scale * (pole - butt);
        const past = top - scale * pole - 0.16;
        const arm = (x: number, y: number) => {
            const shoulder = [x, 1.45, 0];
            const elbow = [x, 1.15, 0.2];
            const wrist = [0, y, 0.33];
            const hand = [0, y, 0.4];
            return [...shoulder, ...elbow, ...wrist, ...hand];
        };
        for (const left of [true, false]) {
            const frame = [0, top, 0.4, 0, scale, 0, 1, 0, 0];
            const pose = [
                ...frame,
                1,
                0,
                0,
                0,
                0, // facing forward, stationary, not held in a plane
                ...arm(0.2, left ? grip : past),
                ...arm(-0.2, left ? past : grip),
            ];
            const read: SilkReader = (_, out, o) => out.set(pose, o);
            springs.solve(cloth, 2, 0, read, springs.replay(), ends);
            expect([...springs.free]).toEqual(left ? [0, 1] : [1, 0]);
            expect(ends.every(Number.isFinite)).toBe(true);
        }
    },
);
