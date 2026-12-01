// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BIGHS_SITE } from "../bighs";
import { HS_SITE } from "../hs";
import { landRoadsOf, type SiteLayout } from "../hs/site";

/**
 * The school sites' layouts, at the reference field size (where a layout
 * offset is the distance from the field center): every paved lot opens onto
 * a road. Off that size, lots and the roads they open onto move together
 * (`buildSite`).
 */
const roadRects = (site: SiteLayout) =>
    site.roads.flatMap((r) =>
        r.points.slice(1).map((b, i) => {
            const a = r.points[i];
            const h = r.width / 2;
            return {
                x0: Math.min(a[0], b[0]) - h,
                x1: Math.max(a[0], b[0]) + h,
                z0: Math.min(a[1], b[1]) - h,
                z1: Math.max(a[1], b[1]) + h,
            };
        }),
    );

describe.each([
    ["hs", HS_SITE],
    ["bighs", BIGHS_SITE],
])("%s site", (_, site) => {
    it("opens every paved lot onto a road", () => {
        const roads = roadRects(site);
        for (const lot of site.lots) {
            const l = {
                x0: lot.dx - lot.w / 2,
                x1: lot.dx + lot.w / 2,
                z0: lot.dz - lot.d / 2,
                z1: lot.dz + lot.d / 2,
            };
            const touches = roads.some(
                (r) =>
                    l.x0 <= r.x1 + 0.5 &&
                    l.x1 >= r.x0 - 0.5 &&
                    l.z0 <= r.z1 + 0.5 &&
                    l.z1 >= r.z0 - 0.5,
            );
            expect(touches, JSON.stringify(lot)).toBe(true);
        }
    });
});

describe("landRoadsOf", () => {
    it("carries on the roads that leave the painted square", () => {
        expect(landRoadsOf(HS_SITE)).toEqual([
            { along: "x", at: 138, width: 8 },
        ]);
        expect(landRoadsOf(BIGHS_SITE)).toEqual([
            { along: "x", at: 228, width: 10 },
            { along: "z", at: 285, to: 228, width: 8 },
            { along: "x", at: -290, width: 8 },
        ]);
    });

    it("starts a road from inside at its inner end, toward the edge", () => {
        const site = {
            size: 200,
            roads: [
                {
                    width: 6,
                    points: [
                        [20, 30],
                        [120, 30],
                    ] as [number, number][],
                },
            ],
        };
        expect(landRoadsOf(site)).toEqual([
            { along: "x", at: 30, from: 20, width: 6 },
        ]);
        // Moved with the field: the inner end and the road's line follow.
        expect(
            landRoadsOf(site, ([x, z]) => [
                Math.abs(x) >= 100 ? x : x + 5,
                z - 3,
            ]),
        ).toEqual([{ along: "x", at: 27, from: 25, width: 6 }]);
    });
});
