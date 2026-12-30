import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
    BAKE_FORMAT,
    BAKE_GLSL,
    BAKE_MEMORY_BUDGET,
    bakeCapacity,
    bakeExcerpt,
    bakeImage,
    bakeLimits,
    bakeTexture,
    boneElement,
    boneOffset,
    BONE_FLOATS,
    lerpBone,
    MAX_ROWS_PER_COLUMN,
    MAX_TEXTURE,
    MIN_TEXTURE,
    newBakeData,
    readBone,
    readTurnData,
    releaseAfterUpload,
    roomForBuiltChanges,
    rowTexel,
    rowTexels,
    TEXEL_FLOATS,
    TEXELS_PER_BONE,
    writeBone,
    writeHandShape,
    writeTurnData,
    columnBytes,
    type BakeImage,
} from "../bakeFormat";
import { bakeLayout } from "../bakeLayout";
import { PASS_FRAG } from "../composer";

const BONES = 5;
const ROWS = 23;
const PER_COLUMN = 7;

/** A bake of ROWS rows wrapped into columns of PER_COLUMN, every float distinct. */
function image(): BakeImage {
    const columns = Math.ceil(ROWS / PER_COLUMN);
    const width = rowTexels(BONES) * columns;
    const img = {
        data: newBakeData(width, PER_COLUMN),
        width,
        rowsPerColumn: PER_COLUMN,
    };
    for (let row = 0; row < ROWS; row++)
        for (let bone = 0; bone < BONES; bone++)
            writeBone(
                img,
                BONES,
                row,
                bone,
                Array.from(
                    { length: BONE_FLOATS },
                    (_, k) => row * 1000 + bone * 100 + k,
                ),
            );
    return img;
}

describe("bakeFormat", () => {
    it("reads back every bone it writes, across columns", () => {
        const img = image();
        for (let row = 0; row < ROWS; row++)
            for (let bone = 0; bone < BONES; bone++) {
                const m = readBone(img, BONES, row, bone);
                expect(m.length).toBe(BONE_FLOATS);
                for (let k = 0; k < BONE_FLOATS; k++) {
                    expect(m[k]).toBe(row * 1000 + bone * 100 + k);
                    expect(boneElement(img, BONES, row, bone, k)).toBe(m[k]);
                }
            }
    });

    it("puts a bone's columns in consecutive texels at rowTexel", () => {
        const img = image();
        for (const [row, bone] of [
            [0, 0],
            [6, 4],
            [7, 0],
            [15, 2],
            [22, 4],
        ]) {
            const [x, y] = rowTexel(
                { bones: BONES, rowsPerColumn: PER_COLUMN },
                row,
                bone,
            );
            const o = boneOffset(img, BONES, row, bone);
            expect(o).toBe((y * img.width + x) * TEXEL_FLOATS);
            expect(x % TEXELS_PER_BONE).toBe(0);
            expect(y).toBe(row % PER_COLUMN);
        }
    });

    it("gives a view of the bake, not a copy", () => {
        const img = image();
        readBone(img, BONES, 9, 3)[5] = -1;
        expect(boneElement(img, BONES, 9, 3, 5)).toBe(-1);
    });

    it("blends a bone between two rows", () => {
        const img = image();
        const out = lerpBone(img, BONES, 2, 16, 0.25, 1, new Float32Array(16));
        for (let k = 0; k < 16; k++)
            expect(out[k]).toBeCloseTo(
                0.75 * (2000 + 100 + k) + 0.25 * (16000 + 100 + k),
                3,
            );
    });

    it("keeps the turn data in the root bone's fourth row, and only there", () => {
        const img = image();
        const before = readBone(img, BONES, 12, 2).slice();
        writeTurnData(img, BONES, 12, 2, 0.5, -0.25, 1.5);
        expect(
            [0, 1, 2].map((k) => readTurnData(img, BONES, 12, 2, k)),
        ).toEqual([0.5, -0.25, 1.5]);
        const after = readBone(img, BONES, 12, 2);
        // column-major: the fourth row is entries 3, 7 and 11 (15 stays)
        for (let k = 0; k < 16; k++)
            expect(after[k]).toBe(
                k === 3 ? 0.5 : k === 7 ? -0.25 : k === 11 ? 1.5 : before[k],
            );
        expect(readBone(img, BONES, 12, 1)[15]).toBe(12000 + 100 + 15);
    });

    it("holds exactly bakeCapacity rows within the texture limits", () => {
        const bones = 24;
        const cap = bakeCapacity(bones);
        expect(cap).toBe(
            MAX_ROWS_PER_COLUMN *
                Math.floor(MAX_TEXTURE / (bones * TEXELS_PER_BONE)),
        );
        const entry = (frames: number) => ({
            name: "all",
            channel: "feet" as const,
            frames,
        });
        expect(
            bakeLayout([entry(cap - 1)], { bones }).width,
        ).toBeLessThanOrEqual(MAX_TEXTURE);
        expect(() => bakeLayout([entry(cap)], { bones })).toThrow();
    });

    it("makes an RGBA float texture and reads it back through bakeImage", () => {
        const img = image();
        const texture = bakeTexture(THREE, img.data, img.width, PER_COLUMN);
        expect(texture.format).toBe(THREE.RGBAFormat);
        expect(texture.type).toBe(THREE.FloatType);
        const back = bakeImage({
            format: BAKE_FORMAT,
            texture,
            rowsPerColumn: PER_COLUMN,
        });
        expect(back.data).toBe(img.data);
        expect(back.width).toBe(img.width);
        expect(() =>
            bakeImage({
                format: "rgba16f-3x4" as typeof BAKE_FORMAT,
                texture,
                rowsPerColumn: PER_COLUMN,
            }),
        ).toThrow();
    });

    it("gives the compose pass its reads, from the same constants", () => {
        expect(PASS_FRAG).toContain(BAKE_GLSL);
        for (const fn of [
            "ivec2 bakedRow(int row)",
            "mat4 bakedBone(int bone, ivec2 at)",
            "mat4 sampleBone(",
            "vec3 turnData(ivec2 at)",
        ])
            expect(BAKE_GLSL).toContain(fn);
        expect(BAKE_GLSL).toContain(`bone * ${TEXELS_PER_BONE}`);
        expect(BAKE_GLSL).toContain(`uBones * ${TEXELS_PER_BONE}`);
        // the turn data's three fields, each a texel's w
        expect(BAKE_GLSL.match(/, 0\)\.w/g)).toHaveLength(3);
    });
});

describe("bakeFormat's device limits", () => {
    const BONES_24 = 24;
    const MiB = 1024 * 1024;

    it("sizes columns and the width to the device, from 2048 to 4096", () => {
        expect(bakeLimits(16384, "desktop")).toEqual({
            rowsPerColumn: MAX_TEXTURE,
            maxWidth: MAX_TEXTURE,
            maxBytes: BAKE_MEMORY_BUDGET.desktop,
        });
        expect(bakeLimits(4096, "web")).toEqual({
            rowsPerColumn: 4096,
            maxWidth: 4096,
            maxBytes: BAKE_MEMORY_BUDGET.web,
        });
        const small = bakeLimits(2048, "desktop");
        expect([small.rowsPerColumn, small.maxWidth]).toEqual([2048, 2048]);
        // never under what WebGL2 guarantees
        expect(bakeLimits(1024, "desktop").rowsPerColumn).toBe(MIN_TEXTURE);
        expect(BAKE_MEMORY_BUDGET.web).toBeLessThan(BAKE_MEMORY_BUDGET.desktop);
    });

    it("holds 42 columns of 4096 rows at 24 bones, inside the desktop budget", () => {
        const limits = bakeLimits(4096, "desktop");
        expect(columnBytes(BONES_24, 4096)).toBe(6 * MiB);
        expect(bakeCapacity(BONES_24, limits)).toBe(42 * 4096);
        expect(42 * columnBytes(BONES_24, 4096)).toBeLessThanOrEqual(
            limits.maxBytes,
        );
        // twice the rows of WebGL2's 2048-row columns
        expect(bakeCapacity(BONES_24, limits)).toBe(2 * bakeCapacity(BONES_24));
        // a 2048 GPU: 21 columns of 2048
        expect(bakeCapacity(BONES_24, bakeLimits(2048, "desktop"))).toBe(
            21 * 2048,
        );
    });

    it("lets the memory budget cut the columns below the texture's width", () => {
        const web = bakeLimits(4096, "web");
        const cap = bakeCapacity(BONES_24, web);
        expect(cap).toBe(26 * 4096); // 160 MiB in 6 MiB columns
        expect(cap).toBeLessThan(
            bakeCapacity(BONES_24, { ...web, maxBytes: Infinity }),
        );
        expect((cap / 4096) * columnBytes(BONES_24, 4096)).toBeLessThanOrEqual(
            web.maxBytes,
        );
        expect(bakeCapacity(BONES_24, { ...web, maxBytes: 1 })).toBe(0);
    });

    it("leaves built changes room only under the memory budget", () => {
        const desktop = bakeLimits(4096, "desktop");
        const web = bakeLimits(4096, "web");
        const others = 72_000;
        // the rows built changes may take, then the bake's bytes at its fullest
        const fullest = (limits: typeof desktop, room: number) =>
            Math.ceil((others + room) / limits.rowsPerColumn) *
            columnBytes(BONES_24, limits.rowsPerColumn);
        const roomDesktop = roomForBuiltChanges(BONES_24, desktop, others);
        expect(roomDesktop).toBe(42 * 4096 - others - 4096);
        expect(fullest(desktop, roomDesktop)).toBeLessThanOrEqual(
            desktop.maxBytes,
        );
        const half = { ...desktop, maxBytes: 128 * MiB };
        const roomHalf = roomForBuiltChanges(BONES_24, half, others);
        expect(roomHalf).toBe(21 * 4096 - others - 4096);
        expect(fullest(half, roomHalf)).toBeLessThanOrEqual(half.maxBytes);
        // the web budget leaves less room, and none (never negative) once
        // the shipped rows alone spend it
        expect(roomForBuiltChanges(BONES_24, web, others)).toBe(
            26 * 4096 - others - 4096,
        );
        expect(roomForBuiltChanges(BONES_24, web, 110_000)).toBe(0);
    });

    it("lays out, addresses and reads back rows in columns of 4096", () => {
        const layout = bakeLayout(
            [
                { name: "a", channel: "feet", frames: 5000 },
                { name: "b", channel: "horn", frames: 3999 },
            ],
            { bones: BONES_24, maxRows: 4096, maxWidth: 4096 },
        );
        expect(layout.total).toBe(9001);
        expect([layout.rowsPerColumn, layout.columns]).toEqual([4096, 3]);
        expect(layout.width).toBe(3 * rowTexels(BONES_24));

        // a narrow bake (two bones) is enough to check the addressing
        const bones = 2;
        const grid = { bones, rowsPerColumn: 4096 };
        expect(rowTexel(grid, 4095, 1)).toEqual([TEXELS_PER_BONE, 4095]);
        expect(rowTexel(grid, 4096, 0)).toEqual([rowTexels(bones), 0]);
        expect(rowTexel(grid, 4096 * 2 + 7, 1)).toEqual([
            2 * rowTexels(bones) + TEXELS_PER_BONE,
            7,
        ]);
        const width = rowTexels(bones) * 3;
        const img: BakeImage = {
            data: newBakeData(width, 4096),
            width,
            rowsPerColumn: 4096,
        };
        const m = (row: number) =>
            Array.from({ length: BONE_FLOATS }, (_, k) => row + k / 16);
        for (const row of [0, 4095, 4096, 8191, 8192, 12287])
            writeBone(img, bones, row, 1, m(row));
        for (const row of [0, 4095, 4096, 8191, 8192, 12287]) {
            expect([...readBone(img, bones, row, 1)]).toEqual(m(row));
            const [x, y] = rowTexel(grid, row, 1);
            expect(boneOffset(img, bones, row, 1)).toBe(
                (y * width + x) * TEXEL_FLOATS,
            );
        }
        // the row before a column break and the one after it don't share texels
        expect(readBone(img, bones, 4095, 0)[0]).toBe(0);
    });
});

describe("bakeFormat's CPU excerpt", () => {
    it("reads its bones float for float as the full image does", () => {
        const img = image();
        // as baked: a fourth row of 0, 0, 0, 1, but for bone 3's turn data
        for (let row = 0; row < ROWS; row++)
            for (const bone of [1, 3]) {
                const m = readBone(img, BONES, row, bone);
                m[3] = m[7] = m[11] = 0;
                m[15] = 1;
                if (bone === 3)
                    writeTurnData(img, BONES, row, 3, row + 0.1, -row, 0.3);
            }
        const ex = bakeExcerpt(img, BONES, ROWS, [1, 3], 3);
        // two bones of twelve floats, and the turn data's three
        expect(ex.data.length).toBe(ROWS * 27);
        const a = new Float32Array(16),
            b = new Float32Array(16);
        for (let row = 0; row < ROWS - 1; row++)
            for (const bone of [1, 3]) {
                for (let k = 0; k < 16; k++)
                    if (k % 4 < 3)
                        expect(boneElement(ex, BONES, row, bone, k)).toBe(
                            boneElement(img, BONES, row, bone, k),
                        );
                for (let t = 0; t < 3; t++)
                    expect(readTurnData(ex, BONES, row, 3, t)).toBe(
                        readTurnData(img, BONES, row, 3, t),
                    );
                lerpBone(img, BONES, row, row + 1, 0.3, bone, a);
                lerpBone(ex, BONES, row, row + 1, 0.3, bone, b);
                if (bone === 3) a[3] = a[7] = a[11] = 0;
                expect(b).toEqual(a);
            }
        expect(() => readTurnData(ex, BONES, 0, 1, 0)).toThrow(/turn data/);
        expect(() => boneElement(ex, BONES, 0, 2, 0)).toThrow(/isn't kept/);
    });

    it("doesn't keep a hand's shape: its matrix reads as a plain one", () => {
        const img = image();
        writeHandShape(img, BONES, 4, 1, [0.5, -0.2, 0.1, 0.03]);
        const ex = bakeExcerpt(img, BONES, ROWS, [1], null);
        expect(ex.data.length).toBe(ROWS * 12);
        const m = lerpBone(ex, BONES, 4, 4, 0, 1, new Float32Array(16));
        expect([m[3], m[7], m[11], m[15]]).toEqual([0, 0, 0, 1]);
        expect(m[12]).toBe(boneElement(img, BONES, 4, 1, 12));
    });

    it("lets the texture's texels go once uploaded", () => {
        const img = image();
        const texture = bakeTexture(THREE, img.data, img.width, PER_COLUMN);
        releaseAfterUpload(texture);
        const bake = {
            format: BAKE_FORMAT,
            texture,
            rowsPerColumn: PER_COLUMN,
        };
        expect(bakeImage(bake).data).toBe(img.data);
        // three calls onUpdate once it has uploaded the texture
        texture.onUpdate!(texture);
        expect(texture.image.data).toBeNull();
        expect([texture.image.width, texture.image.height]).toEqual([
            img.width,
            PER_COLUMN,
        ]);
        // a later upload (a restored context) only allocates
        expect(texture.source.dataReady).toBe(false);
        expect(texture.onUpdate).toBeNull();
        expect(() => bakeImage(bake)).toThrow(/excerpt/);
    });
});
