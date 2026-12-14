import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readDrlDocument } from "../drl/drlDocument";
import { drlToDrillShow } from "../drl/drlShow";
import { positionAt } from "../drl/drlPaths";

const fixturePath = fileURLToPath(
    new URL("./fixtures/sample.drl", import.meta.url),
);

// The sample is a licensed show design, so it is gitignored. When present,
// these checks run the whole reader against it. They assert structure and
// internal consistency only, so no show content is written into this file.
const describeWithFixture = existsSync(fixturePath) ? describe : describe.skip;

describeWithFixture("parseDrlDocument (real sample)", () => {
    const bytes = () => readFileSync(fixturePath);

    it("reads the whole archive with one keyframe per performer per set", () => {
        const doc = readDrlDocument(bytes());
        expect(doc.performers.length).toBeGreaterThan(0);
        expect(doc.sets.length).toBeGreaterThan(1);
        for (const p of doc.performers) {
            expect(p.keyframes).toHaveLength(doc.sets.length);
        }
        expect(doc.setStartMs).toHaveLength(doc.sets.length);
    });

    it("chains each move's legs from one set's spot to the next", () => {
        const doc = readDrlDocument(bytes());
        for (const p of doc.performers) {
            for (let i = 0; i + 1 < doc.sets.length; i++) {
                const kf = p.keyframes[i]!;
                const legs = kf.legs;
                expect(legs.length).toBeGreaterThan(0);
                const start = positionAt(legs[0]!.items, 0);
                expect(start.x).toBeCloseTo(kf.position.x, 4);
                expect(start.y).toBeCloseTo(kf.position.y, 4);
                for (let j = 0; j + 1 < legs.length; j++) {
                    const end = positionAt(legs[j]!.items, 1);
                    const next = positionAt(legs[j + 1]!.items, 0);
                    expect(next.x).toBeCloseTo(end.x, 4);
                    expect(next.y).toBeCloseTo(end.y, 4);
                }
                const end = positionAt(legs[legs.length - 1]!.items, 1);
                const arrive = p.keyframes[i + 1]!.position;
                expect(end.x).toBeCloseTo(arrive.x, 4);
                expect(end.y).toBeCloseTo(arrive.y, 4);
                // Leg counts add up to the set's counts.
                const counts = legs.reduce((a, l) => a + l.counts, 0);
                const setCounts = doc.sets[i]!.subsets.reduce(
                    (a, s) => a + s.counts,
                    0,
                );
                expect(counts).toBe(setCounts);
            }
        }
    });

    it("turns sets and subsets into ordered pages with consistent counts", () => {
        const doc = readDrlDocument(bytes());
        const show = drlToDrillShow(doc);
        const subsetCount = doc.sets.reduce((a, s) => a + s.subsets.length, 0);
        expect(show.sets).toHaveLength(subsetCount);
        expect(show.sets[0]!.counts).toBe(0);
        expect(show.sets[0]!.name).toBe(`${doc.firstSetNumber}`);
        let start = 0;
        for (const set of show.sets) {
            start += set.counts;
            expect(set.startCount).toBe(start);
            expect(set.name).toMatch(set.isSubset ? /^\d+[A-Z]+$/ : /^\d+$/);
            const ids = [...show.performers, ...show.props].map((p) => p.id);
            expect(Object.keys(set.coordinates).sort()).toEqual(ids.sort());
        }
        expect(show.totalCounts).toBe(start + (show.trailingCounts ?? 0));
        // One audio time per count, increasing.
        const ts = show.audioSync!.timestamps;
        expect(ts).toHaveLength(show.totalCounts + 1);
        for (let i = 1; i < ts.length; i++)
            expect(ts[i]!).toBeGreaterThan(ts[i - 1]!);
    });

    it("keeps drawn paths that start and end on the page spots", () => {
        const show = drlToDrillShow(readDrlDocument(bytes()));
        let paths = 0;
        show.sets.forEach((set, i) => {
            for (const [id, path] of Object.entries(set.paths ?? {})) {
                paths++;
                const prev = show.sets[i - 1]!.coordinates[id]!;
                expect(path.from.x).toBeCloseTo(prev.x, 3);
                expect(path.from.y).toBeCloseTo(prev.y, 3);
                const last = path.segments[path.segments.length - 1]!;
                expect(last.to.x).toBeCloseTo(set.coordinates[id]!.x, 3);
                expect(last.to.y).toBeCloseTo(set.coordinates[id]!.y, 3);
                expect(last.at).toBeCloseTo(1, 6);
            }
            for (const group of set.followTheLeader ?? []) {
                expect(group.performerIds.length).toBeGreaterThan(1);
                for (const id of group.performerIds)
                    expect(set.paths?.[id]).toBeDefined();
            }
        });
        expect(paths).toBeGreaterThan(0);
    });

    it("reads props with their box sizes", () => {
        const show = drlToDrillShow(readDrlDocument(bytes()));
        for (const prop of show.props) {
            expect(prop.propSize!.width).toBeGreaterThan(0);
            expect(prop.propSize!.height).toBeGreaterThan(0);
        }
    });
});
