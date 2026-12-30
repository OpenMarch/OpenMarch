import { describe, expect, it } from "vitest";
import type { Checkpoint } from "@openmarch/core";
import { footballMidfieldYards } from "../footballMidfield";
import FieldPropertiesTemplates from "../../FieldProperties.templates";

const line = (terseName: string, steps: number): Checkpoint => ({
    id: steps,
    name: terseName,
    terseName,
    axis: "x",
    stepsFromCenterFront: steps,
    useAsReference: true,
    visible: true,
});

describe("footballMidfieldYards", () => {
    it.each(Object.values(FieldPropertiesTemplates))(
        "$name: 40 on a six-man field, else 50",
        (fp) => {
            expect(footballMidfieldYards(fp.xCheckpoints)).toBe(
                fp.name.startsWith("Six-man") ? 40 : 50,
            );
        },
    );

    it("keeps six-man when a few lines were moved or renamed", () => {
        const fp =
            FieldPropertiesTemplates.SIX_MAN_FOOTBALL_FIELD_WITH_END_ZONES;
        const edited = fp.xCheckpoints.map((c, i) =>
            i < 3
                ? { ...c, stepsFromCenterFront: c.stepsFromCenterFront - 1 }
                : c,
        );
        expect(footballMidfieldYards(edited)).toBe(40);
    });

    it("reads the field's own yard-line spacing", () => {
        const sixStep = [line("30", -12), line("40", 0), line("30", 12)];
        expect(footballMidfieldYards(sixStep, 6)).toBe(40);
    });

    it("stays 50 for a custom field whose numbers don't say", () => {
        expect(footballMidfieldYards([])).toBe(50);
        expect(footballMidfieldYards([line("A", 0), line("B", 8)])).toBe(50);
        // One side only: not enough to call the field 80 yards
        expect(footballMidfieldYards([line("35", 8), line("30", 16)])).toBe(50);
    });
});
