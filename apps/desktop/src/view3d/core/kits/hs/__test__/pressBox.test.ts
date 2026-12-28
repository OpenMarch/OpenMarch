import { beforeAll, describe, expect, it } from "vitest";
import {
    Box3,
    BoxGeometry,
    Matrix4,
    MeshBasicMaterial,
    Ray,
    Vector3,
} from "three";
import { ft, setTexturePainting } from "../../../environment";
import { BoxBatch } from "../geometry";
import { buildPressBox, type PressBoxInput } from "../pressBox";

beforeAll(() => setTexturePainting(false));

function build(over: Partial<PressBoxInput> = {}) {
    const props = new BoxBatch();
    const input: PressBoxInput = {
        width: ft(90),
        height: ft(12),
        lift: ft(8),
        stories: 1,
        top: 6,
        back: 20,
        homeColor: "#6442ff",
        text: "",
        high: true,
        steel: new BoxBatch(),
        props,
        ...over,
    };
    const press = buildPressBox(input);
    const mesh = props.build(
        new BoxGeometry(1, 1, 1),
        new MeshBasicMaterial(),
        "props",
    );
    const boxes: Box3[] = [];
    const m = new Matrix4();
    for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        boxes.push(
            new Box3(
                new Vector3(-0.5, -0.5, -0.5),
                new Vector3(0.5, 0.5, 0.5),
            ).applyMatrix4(m),
        );
    }
    press.dispose();
    return { press, boxes, back: input.back };
}

describe("buildPressBox eye", () => {
    // A camera panned sideways from the press box eye slides along the glass.
    // Before, the eye sat just under the open shutters' lower edge, so a pan
    // passed under one and its underside filled the view.
    it.each([
        ["one story", { stories: 1, height: ft(12) }],
        ["two stories", { stories: 2, height: ft(22), width: ft(120) }],
        [
            "Big high school",
            { stories: 3, height: ft(36), width: ft(180), lift: ft(4) },
        ],
    ])("a sideways pan along the glass stays clear (%s)", (_, over) => {
        const { press, boxes, back } = build(over);
        const [, y, z] = press.eye;
        // Everything in front of the glass: the shutters and their frames.
        const outside = boxes.filter((b) => b.min.z < back - 0.05);
        expect(outside.length).toBeGreaterThan(0);
        const ray = new Ray(new Vector3(-200, y, z), new Vector3(1, 0, 0));
        // Clear by a margin: an eye a few centimeters under a shutter's lip
        // already has the shutter filling the top of the view.
        for (const b of outside) {
            expect(ray.intersectsBox(b.clone().expandByScalar(0.25))).toBe(
                false,
            );
        }
    });

    it("stays close to the glass", () => {
        const { press, back } = build();
        expect(back - press.eye[2]).toBeLessThan(2);
    });
});
