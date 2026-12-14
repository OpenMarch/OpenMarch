import { describe, expect, it } from "vitest";
import { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { planField, type FieldRole } from "@/view3d/core/field";
import { DEFAULT_VENUE_PARAMS } from "@/view3d/core/venueSettings";
import {
    FULL_SIZE_FLOOR,
    indoorFloorTemplate,
} from "@/global/classes/fieldTemplates/indoorFloors";
import {
    VENUE_LOOKS,
    fieldWash,
    planBaseColor,
    standsWash,
    styleBaseColor,
    venueAround,
    venueLook,
    venuePaintedMarkings,
    venuePasses,
    washBackground,
    washedColor,
    withLightLines,
} from "../fieldVenue";

const fp = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const turf = planField({
    fieldProperties: fp,
    style: "turf",
    params: { ...DEFAULT_VENUE_PARAMS, endZoneText: "OPENMARCH" },
});
const roles = (items: { role: FieldRole }[]) =>
    new Set(items.map((i) => i.role));
const GRID_DRAWS: FieldRole[] = ["yardLine", "hash", "yardNumber", "border"];

describe("venueLook", () => {
    it("is null when the venue is off or unset", () => {
        expect(venueLook("off", "turf")).toBeNull();
        expect(venueLook(undefined, "turf")).toBeNull();
        expect(venueLook("faint", "turf")).toBe(VENUE_LOOKS.faint);
    });

    it("is null on a Field only venue, whatever look is kept for other shows", () => {
        expect(venueLook("full", "theme")).toBeNull();
        expect(venueLook("full", "tarp")).toBe(VENUE_LOOKS.full);
    });
});

describe("venueAround", () => {
    it("draws Turf edge only on stadium turf, and None elsewhere", () => {
        expect(venueAround(undefined, "turf")).toBe("edge");
        expect(venueAround("edge", "tarp")).toBe("field");
        expect(venueAround("stands", "tarp")).toBe("stands");
    });

    it("washes Faint lighter than Soft, and Soft lighter than Full color", () => {
        expect(VENUE_LOOKS.faint.amount).toBeLessThan(VENUE_LOOKS.soft.amount);
        expect(VENUE_LOOKS.soft.amount).toBeLessThan(VENUE_LOOKS.full.amount);
    });
});

describe("venuePasses", () => {
    it("leaves out what the 2D grid draws, and keeps the turf, end zones and logo", () => {
        const [pass, ...rest] = venuePasses(turf, VENUE_LOOKS.faint);
        expect(rest).toHaveLength(0);
        const kept = roles(pass.items);
        for (const role of GRID_DRAWS) expect(kept.has(role)).toBe(false);
        for (const role of [
            "background",
            "stripe",
            "endZone",
            "endZoneText",
            "centerLogo",
        ] as FieldRole[])
            expect(kept.has(role)).toBe(true);
    });

    it("keeps everything in Full color", () => {
        const [pass] = venuePasses(turf, VENUE_LOOKS.full);
        expect(pass.items).toHaveLength(turf.items.length);
    });

    it("paints only end zones, lightly, then the lettering and logo for Markings only", () => {
        const [zones, marks] = venuePasses(turf, VENUE_LOOKS.markings);
        expect(zones.alpha).toBeLessThan(1);
        expect(roles(zones.items)).toEqual(
            new Set(["endZone", "endZoneBorder"]),
        );
        expect(marks.alpha).toBe(1);
        expect(roles(marks.items)).toEqual(
            new Set(["endZoneText", "centerLogo"]),
        );
    });
});

describe("venuePaintedMarkings", () => {
    it("hands the turf's lines, hashes, numbers and border to the venue in Full color", () => {
        const painted = venuePaintedMarkings(turf, VENUE_LOOKS.full, fp);
        expect(painted.kinds).toEqual(
            new Set(["yardLine", "yardNumber", "border"]),
        );
        expect(painted.hashRows).toEqual(
            new Set(
                fp.yCheckpoints
                    .filter((c) => c.visible)
                    .map((c) => c.stepsFromCenterFront),
            ),
        );
    });

    it("leaves a college field's grid back hash to the grid, since the turf paints the real one", () => {
        const college =
            FieldPropertiesTemplates.COLLEGE_FOOTBALL_FIELD_NO_END_ZONES;
        const plan = planField({
            fieldProperties: college,
            style: "turf",
            params: DEFAULT_VENUE_PARAMS,
        });
        const { hashRows } = venuePaintedMarkings(
            plan,
            VENUE_LOOKS.full,
            college,
        );
        expect(hashRows.has(-53.33)).toBe(true);
        expect(hashRows.has(-52)).toBe(false);
    });

    it("leaves the grid whole in the other looks", () => {
        for (const look of [
            VENUE_LOOKS.faint,
            VENUE_LOOKS.soft,
            VENUE_LOOKS.markings,
        ])
            expect(venuePaintedMarkings(turf, look, fp)).toEqual({
                kinds: new Set(),
                hashRows: new Set(),
            });
    });

    it("keeps the grid's lines and numbers on a tarp, which paints only its edge, marks and dots", () => {
        const tarp = planField({
            fieldProperties: indoorFloorTemplate(FULL_SIZE_FLOOR, 22.5),
            style: "tarp",
            params: DEFAULT_VENUE_PARAMS,
        });
        const floor = indoorFloorTemplate(FULL_SIZE_FLOOR, 22.5);
        expect(venuePaintedMarkings(tarp, VENUE_LOOKS.full, floor)).toEqual({
            kinds: new Set(["border"]),
            hashRows: new Set(),
        });
    });
});

describe("colors", () => {
    it("reads the turf's base color from the plan", () => {
        const [r, g, b] = planBaseColor(turf);
        expect(g).toBeGreaterThan(r);
        expect(g).toBeGreaterThan(b);
    });

    it("washes toward the background by the look's amount", () => {
        const white = { r: 255, g: 255, b: 255 };
        const base = styleBaseColor("turf", white);
        const faint = washedColor(white, base, VENUE_LOOKS.faint);
        const full = washedColor(white, base, VENUE_LOOKS.full);
        // Faint stays near white; Full color is far darker
        expect(faint.r).toBeGreaterThan(200);
        expect(full.g).toBeLessThan(faint.g);
        // Markings only leaves the background as it is
        expect(washedColor(white, base, VENUE_LOOKS.markings)).toBe(white);
    });

    it("draws the lines in light ink without touching the show's theme", () => {
        const light = withLightLines(fp);
        expect(light).toBeInstanceOf(FieldProperties);
        expect(light.theme.primaryStroke).toMatchObject({
            r: 255,
            g: 255,
            b: 255,
        });
        expect(fp.theme.primaryStroke).toMatchObject({ r: 0, g: 0, b: 0 });
        expect(light.width).toBe(fp.width);
    });
});

describe("the wash around the field (#1228)", () => {
    // The page around the field (`--color-bg-1`) in each theme, and a show's light field
    const DARK_PAGE: [number, number, number] = [0.06, 0.05, 0.07];
    const LIGHT_PAGE: [number, number, number] = [0.93, 0.92, 0.94];
    const field = { r: 240, g: 240, b: 236 };
    const fieldRgb = [240 / 255, 240 / 255, 236 / 255];
    const brightness = ([r, g, b]: number[]) =>
        0.299 * r + 0.587 * g + 0.114 * b;
    const expectColor = (actual: number[], expected: number[]) =>
        expected.forEach((c, i) => expect(actual[i]).toBeCloseTo(c, 9));

    for (const [theme, page, dark] of [
        ["dark", DARK_PAGE, true],
        ["light", LIGHT_PAGE, false],
    ] as const) {
        it(`washes the field toward the field's background in ${theme} mode`, () => {
            const wash = fieldWash(VENUE_LOOKS.soft, field, page, dark);
            expectColor(washBackground(wash, 0), fieldRgb);
        });
    }

    it("fades the turf edge toward the page in dark mode", () => {
        const wash = fieldWash(VENUE_LOOKS.soft, field, DARK_PAGE, true);
        // Where the edge starts to feather out, it washes toward the page it fades into
        expectColor(washBackground(wash, 1), DARK_PAGE);
        expectColor(washBackground(wash, 2), DARK_PAGE);
        // In between it eases from one to the other, with no seam at the field's line
        const mid = washBackground(wash, 0.5);
        for (let i = 0; i < 3; i++) {
            expect(mid[i]).toBeGreaterThanOrEqual(
                Math.min(fieldRgb[i], DARK_PAGE[i]) - 1e-9,
            );
            expect(mid[i]).toBeLessThanOrEqual(
                Math.max(fieldRgb[i], DARK_PAGE[i]) + 1e-9,
            );
        }
    });

    it("keeps the light-mode turf edge fading toward the field's background, as before", () => {
        const wash = fieldWash(VENUE_LOOKS.soft, field, LIGHT_PAGE, false);
        expect(wash.edgeBackground).toEqual(fieldRgb);
        // Not the page: light mode looks exactly as it did before the dark-mode edge
        for (const outside of [0, 0.5, 1, 2]) {
            expectColor(washBackground(wash, outside), fieldRgb);
        }
    });

    it("keeps a white field's light-mode edge white", () => {
        const white = { r: 255, g: 255, b: 255 };
        const wash = fieldWash(VENUE_LOOKS.soft, white, LIGHT_PAGE, false);
        expectColor(washBackground(wash, 1), [1, 1, 1]);
    });

    it("keeps the dark-mode edge dark, not a bright halo", () => {
        const wash = fieldWash(VENUE_LOOKS.soft, field, DARK_PAGE, true);
        expect(brightness(washBackground(wash, 1))).toBeLessThan(0.1);
        expect(brightness(washBackground(wash, 0))).toBeGreaterThan(0.9);
    });

    it("keeps the look's numbers for the field", () => {
        const look = VENUE_LOOKS.faint;
        expect(fieldWash(look, field, DARK_PAGE, true)).toMatchObject({
            amount: look.amount,
            saturation: look.saturation,
            detail: look.detail,
            ink: false,
            background: fieldRgb,
        });
    });

    for (const [theme, page] of [
        ["dark", DARK_PAGE],
        ["light", LIGHT_PAGE],
    ] as const) {
        it(`fades the stands toward the page everywhere in ${theme} mode`, () => {
            const look = VENUE_LOOKS.soft;
            const wash = standsWash(look, page);
            expect(wash).toEqual({
                amount: look.aroundAmount,
                saturation: look.saturation,
                detail: 0,
                ink: false,
                background: page,
                edgeBackground: page,
            });
            expectColor(washBackground(wash, 0), page);
            expectColor(washBackground(wash, 1), page);
        });
    }

    it("shows the stands without color under Markings only", () => {
        expect(standsWash(VENUE_LOOKS.markings, DARK_PAGE)).toMatchObject({
            amount: VENUE_LOOKS.markings.aroundAmount,
            saturation: 0,
            ink: false,
        });
    });
});
