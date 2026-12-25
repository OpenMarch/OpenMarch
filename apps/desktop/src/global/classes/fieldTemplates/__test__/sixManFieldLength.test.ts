import { describe, expect, it } from "vitest";
import type { FieldProperties } from "@openmarch/core";
import FootballTemplates from "../Football";
import {
    resolveTypedPosition,
    yardLineOf,
} from "@/field/editMode/positionInput";
import { addCheckpoint, moveCheckpoints } from "@/field/edits/checkpointEdits";
import { resetNamesEdits } from "@/field/editMode/lineCommands";
import { withFootballEndZones } from "@/view3d/core/field/regulation";

const SIX_MAN = [
    FootballTemplates.SIX_MAN_FOOTBALL_FIELD_NO_END_ZONES,
    FootballTemplates.SIX_MAN_FOOTBALL_FIELD_WITH_END_ZONES,
];

const lineAt = (fp: FieldProperties, steps: number) =>
    fp.xCheckpoints.find((c) => c.stepsFromCenterFront === steps)!;

const xSteps = (fp: FieldProperties) =>
    fp.xCheckpoints.map((c) => c.stepsFromCenterFront).sort((a, b) => a - b);

describe.each(SIX_MAN)("$name", (fp) => {
    it("names a new yard line from its own midfield", () => {
        const { next } = addCheckpoint(fp, { axis: "x", steps: 4 });
        expect(lineAt(next, 4).name).toBe("37.5 yard line");
    });

    it("renames a moved line, yard number and all", () => {
        const five = lineAt(fp, -56);
        const { next } = moveCheckpoints(fp, {
            ids: [{ axis: "x", id: five.id }],
            to: -52,
        });
        const moved = lineAt(next, -52);
        expect(moved.name).toBe("7.5 yard line");
        expect(moved.fieldLabel).toBeUndefined();
    });

    it("has nothing to reset on its own template names", () => {
        const lines = fp.xCheckpoints.map((c) => ({
            axis: "x" as const,
            id: c.id,
        }));
        expect(resetNamesEdits(fp, lines, false)).toEqual([]);
    });
});

describe("six-man typed yard lines", () => {
    const midfieldYards = 40;
    it("reads 39yd from the six-man midfield", () => {
        expect(
            resolveTypedPosition("39yd", {
                axis: "x",
                football: true,
                current: 8,
                midfieldYards,
            }),
        ).toBe(1.6);
        expect(yardLineOf(1.6, midfieldYards)).toBe("39");
    });
});

describe("six-man stadium turf", () => {
    it("adds no lines to the field with end zones", () => {
        const fp = SIX_MAN[1]!;
        expect(withFootballEndZones(fp)).toBe(fp);
    });

    it("adds only the end lines, at 80 steps, to the field without", () => {
        const painted = withFootballEndZones(SIX_MAN[0]!);
        expect(xSteps(painted)).toEqual(xSteps(SIX_MAN[1]!));
    });
});
