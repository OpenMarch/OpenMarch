import { describe, expect, it } from "vitest";
import {
    canonicalJson,
    showFigureLooks,
    type FigurePerformer,
} from "../figures/figureLooks";
import { sectionUniform } from "@/view3d/core/marchers/looks";
import { UNIFORM_PRESET_IDS } from "@/view3d/core/marchers/uniformPresets";
import { SAMPLE_FLATS } from "@/view3d/core/marchers/uniformArtwork";

const band = (...sections: string[]): FigurePerformer[] =>
    sections.map((section, i) => ({ id: i + 1, section }));

const fingerprints = (
    performers: FigurePerformer[],
    settings?: Parameters<typeof showFigureLooks>[1],
) => {
    const { byPerformer } = showFigureLooks(performers, settings);
    return performers.map((p) => byPerformer.get(p.id)!);
};

describe("showFigureLooks", () => {
    it("gives performers carrying the same thing one figure", () => {
        const { byPerformer, looks } = showFigureLooks(
            band("Trumpet", "Trumpet", "Mellophone"),
            null,
        );
        expect(looks.size).toBe(2);
        expect(byPerformer.get(1)).toBe(byPerformer.get(2));
        expect(byPerformer.get(1)).not.toBe(byPerformer.get(3));
        expect(byPerformer.get(1)).toMatch(/^[0-9a-f]{64}$/);
    });

    it("follows the Tuba section's horn", () => {
        const [contra] = fingerprints(band("Tuba"), { tuba: "contra" });
        const [sousaphone] = fingerprints(band("Tuba"), {
            tuba: "sousaphone",
        });
        expect(contra).not.toBe(sousaphone);
        // nothing set is the marching tuba
        expect(fingerprints(band("Tuba"))[0]).toBe(contra);
    });

    it("follows the brass finish for brass only", () => {
        const gold = fingerprints(band("Trumpet", "Snare"), {
            brassFinish: "brass",
        });
        const silver = fingerprints(band("Trumpet", "Snare"), {
            brassFinish: "silver",
        });
        expect(silver[0]).not.toBe(gold[0]);
        expect(silver[1]).toBe(gold[1]);
    });

    it("gives each bass drum size its own figure", () => {
        const bass = fingerprints(
            band("Bass Drum", "Bass Drum", "Bass Drum", "Bass Drum"),
        );
        expect(new Set(bass).size).toBe(4);
    });

    it("doesn't change with what doesn't draw a figure", () => {
        const a = fingerprints(band("Trumpet", "Color Guard"));
        // other ids, another order, settings that don't touch these
        const b = showFigureLooks(
            [
                { id: 40, section: "Color Guard" },
                { id: 7, section: "Trumpet" },
            ],
            { tuba: "sousaphone" },
        );
        expect(b.byPerformer.get(7)).toBe(a[0]);
        expect(b.byPerformer.get(40)).toBe(a[1]);
    });

    it("wears the show's uniform, as the 3D View dresses it", () => {
        const look = (uniforms?: string) =>
            [
                ...showFigureLooks(band("Trumpet"), {
                    uniforms,
                }).looks.values(),
            ][0]!;
        expect(look().colors).toEqual(sectionUniform("Trumpet").colors);
        expect(
            fingerprints(band("Trumpet"), {
                uniforms: UNIFORM_PRESET_IDS[1],
            })[0],
        ).not.toBe(fingerprints(band("Trumpet"))[0]);
    });

    it("colors drum shells OpenMarch purple whatever the uniform (ADR 0015, 2026-12-08)", () => {
        for (const uniforms of UNIFORM_PRESET_IDS)
            for (const section of ["Snare", "Tenors", "Bass Drum"]) {
                const [look] = [
                    ...showFigureLooks(band(section), {
                        uniforms,
                    }).looks.values(),
                ];
                expect(look!.options.carryColor).toBe(0x6442ff);
            }
    });

    it("doesn't take a section's 2D fill for its drum shells or silks", () => {
        // an object that still carries a 2D fill, as figures were once given
        for (const section of ["Snare", "Flag"]) {
            const filled = { id: 1, section, fill: 0xff0000 };
            expect(fingerprints([filled])).toEqual(fingerprints(band(section)));
        }
    });

    it("wears the band's custom uniform, but not on the guard", () => {
        const artwork = { key: "sample" as const, look: SAMPLE_FLATS.look };
        const plain = fingerprints(band("Trumpet", "Color Guard"));
        const worn = fingerprints(band("Trumpet", "Color Guard"), {
            artwork,
        });
        expect(worn[0]).not.toBe(plain[0]);
        // the guard keeps the guard uniform, as in the 3D View
        expect(worn[1]).toBe(plain[1]);
        const [trumpet] = [
            ...showFigureLooks(band("Trumpet"), { artwork }).looks.values(),
        ];
        expect(trumpet!.options.artwork).toBe("sample");
        expect(trumpet).toEqual(
            sectionUniform(
                "Trumpet",
                undefined,
                undefined,
                undefined,
                undefined,
                undefined,
                {},
                artwork,
            ),
        );
    });

    it("gives a performer with no section the plain figure", () => {
        const [none, missing] = fingerprints([
            { id: 1, section: "" },
            { id: 2, section: null },
        ]);
        expect(none).toBe(missing);
    });
});

describe("canonicalJson", () => {
    it("writes keys in order and leaves out undefined", () => {
        expect(canonicalJson({ b: 1, a: [{ d: 2, c: undefined }] })).toBe(
            '{"a":[{"d":2}],"b":1}',
        );
    });
});
