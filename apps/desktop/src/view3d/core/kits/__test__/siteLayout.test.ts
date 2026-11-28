// @vitest-environment node
import { describe, expect, it } from "vitest";
import { BIGHS_SITE } from "../bighs";
import { HS_SITE } from "../hs";
import type { SiteLayout } from "../hs/site";

/**
 * The school sites' layouts, at the reference field size (where a layout
 * offset is the distance from the field center). Every paved lot opens onto a
 * road, and every road that reaches the painted square's edge is one the
 * land carries on.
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
