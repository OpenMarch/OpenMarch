// @vitest-environment node
import { describe, expect, it } from "vitest";
import type { FieldProperties } from "@openmarch/core";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import {
    fieldGeometry,
    moveCheckpoints,
    runFieldEdit,
    setFieldSize,
    type FieldEditResult,
} from "..";

const school = FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
const withZones =
    FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES;
const codes = (r: FieldEditResult) => r.diff.errors.map((e) => e.code);

function dryRun(fp: FieldProperties, args: unknown) {
    const before = JSON.stringify(fp);
    const result = setFieldSize(fp, args as never);
    expect(JSON.stringify(fp)).toBe(before);
    if (!result.diff.ok) expect(result.next).toBe(fp);
    return result;
}

const outer = (fp: FieldProperties) => {
    const xs = [...fp.xCheckpoints].sort(
        (a, b) => a.stepsFromCenterFront - b.stepsFromCenterFront,
    );
    return [xs[0]!, xs[xs.length - 1]!];
};

describe("setFieldSize", () => {
    it("moves both outer X lines in symmetrically and keeps their names", () => {
        const { next, diff } = dryRun(school, { width: 150 });
        expect(diff.ok).toBe(true);
        const geometry = fieldGeometry(next);
        expect(geometry.widthSteps).toBe(150);
        expect(geometry.minXSteps).toBe(-75);
        expect(geometry.maxXSteps).toBe(75);
        const [before0, before1] = outer(school);
        const [left, right] = outer(next);
        expect([left!.id, right!.id]).toEqual([before0!.id, before1!.id]);
        for (const [was, now] of [
            [before0!, left!],
            [before1!, right!],
        ] as const) {
            expect(now.name).toBe(was.name);
            expect(now.terseName).toBe(was.terseName);
            expect(now.fieldLabel).toBe(was.fieldLabel);
        }
        expect(diff.checkpoints.moved.map((m) => m.to).sort()).toEqual([
            -75, 75,
        ]);
        expect(diff.checkpoints.renamed).toEqual([]);
        expect(diff.geometry.sizeChanged).toBe(true);
        // Inner lines stay where they are
        expect(next.xCheckpoints).toHaveLength(school.xCheckpoints.length);
        const inner = (fp: FieldProperties) =>
            fp.xCheckpoints
                .filter((c) => Math.abs(c.stepsFromCenterFront) < 75 - 1e-6)
                .map((c) => [c.id, c.stepsFromCenterFront, c.name]);
        expect(inner(next)).toEqual(inner(school));
    });

    it("moves the back Y line for a depth, keeping its name and the front", () => {
        const { next, diff } = dryRun(school, { depth: 90 });
        expect(diff.ok).toBe(true);
        const g = fieldGeometry(next);
        expect(g.heightSteps).toBe(90);
        expect(g.maxYSteps).toBe(fieldGeometry(school).maxYSteps);
        const back = (fp: FieldProperties) =>
            [...fp.yCheckpoints].sort(
                (a, b) => a.stepsFromCenterFront - b.stepsFromCenterFront,
            )[0]!;
        expect(back(next).id).toBe(back(school).id);
        expect(back(next).name).toBe(back(school).name);
        expect(back(next).terseName).toBe(back(school).terseName);
        expect(fieldGeometry(next).widthSteps).toBe(160);
    });

    it("moves the grid and real back sidelines together, so a depth under 85 works", () => {
        const byName = (fp: FieldProperties, name: string) =>
            fp.yCheckpoints.find((c) => c.name === name)!;
        for (const [depth, real, grid] of [
            [90, -90, -89.67],
            [80, -80, -79.67],
        ] as const) {
            const { next, diff } = dryRun(school, { depth });
            expect(diff.ok).toBe(true);
            expect(
                byName(next, "real back sideline").stepsFromCenterFront,
            ).toBe(real);
            expect(
                byName(next, "grid back sideline").stepsFromCenterFront,
            ).toBe(grid);
            expect(diff.checkpoints.renamed).toEqual([]);
            // The hashes stay where they are
            expect(byName(next, "HS back hash").stepsFromCenterFront).toBe(-56);
        }
    });

    it("refuses a depth that would cross the hashes", () => {
        expect(codes(dryRun(school, { depth: 50 }))).toEqual([
            "size-inside-lines",
        ]);
        expect(codes(dryRun(school, { depth: 56 }))).toEqual([
            "size-inside-lines",
        ]);
    });

    it("makes an uneven field symmetric about center front", () => {
        const right = school.xCheckpoints.reduce((a, b) =>
            b.stepsFromCenterFront > a.stepsFromCenterFront ? b : a,
        );
        const uneven = moveCheckpoints(school, {
            ids: [{ axis: "x", id: right.id }],
            to: 90,
            followNames: false,
        }).next;
        expect(fieldGeometry(uneven).maxXSteps).toBe(90);
        const { next, diff } = dryRun(uneven, { width: 150 });
        expect(diff.ok).toBe(true);
        expect(fieldGeometry(next).minXSteps).toBe(-75);
        expect(fieldGeometry(next).maxXSteps).toBe(75);
        expect(diff.warnings.map((w) => w.code)).not.toContain("asymmetric-x");
    });

    it("does width and depth together as one edit", () => {
        const { next, diff } = dryRun(withZones, { width: 180, depth: 100 });
        expect(diff.ok).toBe(true);
        expect(fieldGeometry(next).widthSteps).toBe(180);
        expect(fieldGeometry(next).heightSteps).toBe(100);
        expect(outer(next).map((c) => c.name)).toEqual([
            "end zone",
            "end zone",
        ]);
    });

    it("is empty when the size is already that", () => {
        const { diff, next } = dryRun(school, { width: 160, depth: 85.33 });
        expect(diff.ok).toBe(true);
        expect(diff.empty).toBe(true);
        expect(next).toBe(school);
    });

    it("differs from moveCheckpoints, which renames the lines by position", () => {
        const [left, right] = outer(school);
        const moved = moveCheckpoints(school, {
            ids: [
                { axis: "x", id: left!.id },
                { axis: "x", id: right!.id },
            ],
            to: 75,
            mirror: true,
        });
        expect(outer(moved.next).map((c) => c.name)).not.toEqual([
            left!.name,
            right!.name,
        ]);
    });

    it("refuses a size that would put the outer lines inside an inner line", () => {
        const result = dryRun(school, { width: 10 });
        expect(codes(result)).toEqual(["size-inside-lines"]);
        expect(codes(dryRun(school, { depth: 5 }))).toEqual([
            "size-inside-lines",
        ]);
    });

    it("refuses missing, non-numeric and non-positive sizes", () => {
        expect(codes(dryRun(school, {}))).toEqual(["invalid-args"]);
        expect(codes(dryRun(school, { width: "wide" }))).toEqual([
            "invalid-args",
        ]);
        expect(codes(dryRun(school, { width: 0 }))).toEqual(["invalid-args"]);
        expect(codes(dryRun(school, { depth: -4 }))).toEqual(["invalid-args"]);
    });

    it("runs by name and respects allowGeometryChange: false", () => {
        const ok = runFieldEdit(school, {
            edit: "setFieldSize",
            args: { width: 150 },
        });
        expect(ok.diff.ok).toBe(true);
        const refused = runFieldEdit(
            school,
            { edit: "setFieldSize", args: { width: 150 } },
            { allowGeometryChange: false },
        );
        expect(codes(refused)).toEqual(["field-resized"]);
    });
});
