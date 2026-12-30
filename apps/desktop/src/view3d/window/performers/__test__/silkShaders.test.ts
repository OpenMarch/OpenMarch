// @vitest-environment node
// cspell:words highp swiftshader blocklist
/**
 * The silks' GLSL against its TypeScript, by running both: the shader's
 * functions compiled in a headless Chromium's WebGL2 and read back through
 * transform feedback, next to `silkNetPoint` and `silkFigurePoint` on the
 * same texture. The 3D View's silks are real ones, caught in the middle of
 * real moves, against the performer and on the ground; the figures' symbols
 * are on poles every way up. Without a Chromium to launch it is skipped and
 * says so.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import {
    SILK_SHEET_SHADER,
    silkCutIndex,
    silkCutProfiles,
    silkPlanar,
} from "@/view3d/core/instruments/silkSheet";
import {
    SILK_FIGURE_TEXELS,
    silkFigurePoint,
    silkFigureShader,
    silkFigureWay,
    writeSilkFigure,
    type SilkFigurePose,
} from "@/view3d/core/instruments/silkFigure";
import {
    silkNetPoint,
    silkNetShader,
    silkNetTexels,
} from "@/view3d/core/instruments/silkNet";
import type { MarcherQuality } from "../marchers/marcherBodies";
import { SILK_NETS_PER_ROW, silkNetFor } from "../marchers/silkNets";
import { SILK_FIGURES_PER_ROW } from "../marchers/silkFigures";
import { SilkStage, flagLook, type StageOptions } from "./silkStage";
import { stageAssets } from "./silkStageAssets";

/** A vertex shader that writes the point `point` works out, its normal and where it lies flat. */
const vertex = (head: string, point: string) => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${SILK_SHEET_SHADER}
${head}
uniform highp sampler2D uSilks;
in vec4 aPoint; // u, v, the silk's place in the texture, its cut
in vec4 aSize; // fly, header, mirror
out vec3 oPos;
out vec3 oNormal;
out vec2 oPlanar;
void main() {
  ${point}
  oPlanar = silkPlanar(aPoint.x, aPoint.y, aPoint.w);
  gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
}`;
/** The floats it writes a point. */
const WRITES = 8;
const netVertex = (quality: MarcherQuality) =>
    vertex(
        silkNetShader(silkNetFor(quality), SILK_NETS_PER_ROW),
        `silkNetLoad(uSilks, int(aPoint.z + 0.5));
  silkNetPoint(aPoint.x, aPoint.y, aSize.xyz, aPoint.w, oPos, oNormal);`,
    );
const figureVertex = vertex(
    silkFigureShader(SILK_FIGURES_PER_ROW),
    "silkFigurePoint(uSilks, int(aPoint.z + 0.5), aPoint.x, aPoint.y, aSize.xyz, aPoint.w, oPos, oNormal);",
);

interface Run {
    vertex: string;
    points: number[];
    sizes: number[];
    data: number[];
    width: number;
    height: number;
}

/** Runs the shader over the points in the page; the feedback floats, or why it couldn't. */
function runInPage(r: Run): number[] | string {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "no WebGL2";
    const program = gl.createProgram()!;
    const fragment =
        "#version 300 es\nprecision highp float;\nout vec4 color;\nvoid main() { color = vec4(0.0); }";
    for (const [type, source] of [
        [gl.VERTEX_SHADER, r.vertex],
        [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
            throw new Error(`compile: ${gl.getShaderInfoLog(s)}`);
        gl.attachShader(program, s);
    }
    gl.transformFeedbackVaryings(
        program,
        ["oPos", "oNormal", "oPlanar"],
        gl.INTERLEAVED_ATTRIBS,
    );
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(`link: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    for (const [name, data] of [
        ["aPoint", r.points],
        ["aSize", r.sizes],
    ] as const) {
        const at = gl.getAttribLocation(program, name);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, 4, gl.FLOAT, false, 0, 0);
    }
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA32F,
        r.width,
        r.height,
        0,
        gl.RGBA,
        gl.FLOAT,
        new Float32Array(r.data),
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.uniform1i(gl.getUniformLocation(program, "uSilks"), 0);
    const n = r.points.length / 4;
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, gl.createBuffer());
    const feedback = gl.createBuffer();
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 8 * 4, gl.STATIC_READ);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, feedback);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, n);
    gl.endTransformFeedback();
    const out = new Float32Array(n * 8);
    gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
    return Array.from(out);
}

/** Silks to compare: where each goes in the texture, past the first row too, and what it is doing. */
const CASES: {
    name: string;
    at: number;
    stage: Omit<StageOptions, "assets">;
    count: number;
    silk?: number;
    cut?: "swing";
}[] = [
    { name: "a carry, still", at: 0, stage: {}, count: 12 },
    {
        name: "a drop spin, marching",
        at: 7,
        stage: {
            cues: [{ from: 8, to: 12, value: "dropSpin" }],
            path: (k) => [0, 0.57 * k],
        },
        count: 9.4,
    },
    {
        name: "flat right, its fly on the ground",
        at: SILK_NETS_PER_ROW - 1,
        stage: { start: "flatRight" },
        count: 12,
    },
    {
        name: "a double toss, turned over",
        at: SILK_NETS_PER_ROW + 2,
        stage: {
            cues: [{ from: 8, to: 12, value: "toss", settings: { turns: 2 } }],
        },
        count: 9,
    },
    {
        name: "a carve over the head",
        at: 12,
        stage: {
            start: "slam",
            cues: [{ from: 8, to: 12, value: "carve" }],
        },
        count: 11.07,
    },
    {
        name: "the left of two swing flags, a mirror image",
        at: SILK_NETS_PER_ROW * 2 + 5,
        stage: {
            look: flagLook("doubleSwingFlag"),
            cues: [{ from: 8, to: 12, value: "dropSpin" }],
        },
        count: 10.2,
        silk: 1,
        cut: "swing",
    },
];
const US = [0, 0.03, 0.21, 0.34, 0.52, 0.77, 0.97];
const VS = [0, 0.26, 0.5, 0.81, 1];

const PROFILES = silkCutProfiles();

/** A symbol's pole: the way to the ground, where its performer stands, and the way across them, in the silk's frame. */
const poseOf = (
    down: number[],
    feet: number[],
    across: number[],
    height: number,
    header: number,
): SilkFigurePose => ({
    way: silkFigureWay(down, feet, header),
    height,
    down,
    feet,
    tall: 1.75,
    across,
});
const SIX_FT = { fly: 1.37, header: 0.9, mirror: 1, cut: 0 };
const SWING = {
    fly: 66 * 0.0254,
    header: 44 * 0.0254,
    mirror: -1,
    cut: silkCutIndex("swing"),
};
const FIGURES: (typeof SIX_FT & {
    name: string;
    at: number;
    phase: number;
    pose: SilkFigurePose;
})[] = [
    {
        name: "an upright pole",
        at: 0,
        ...SIX_FT,
        phase: 1.2,
        pose: poseOf([0, -1, 0], [-0.4, -1.6, 0.1], [0, 0, 1], 1.7, 0.9),
    },
    {
        name: "a leaning pole, its performer near",
        at: 16,
        ...SIX_FT,
        phase: 2.1,
        pose: poseOf(
            [0.3, -0.9, 0.316],
            [0.25, -1.3, 0.2],
            [0.8, 0.267, 0.538],
            1.6,
            0.9,
        ),
    },
    {
        name: "a hoist that ends under the ground, by the legs",
        at: SILK_FIGURES_PER_ROW - 1,
        ...SIX_FT,
        phase: 5.2,
        pose: poseOf([0, -1, 0], [-0.1, -0.6, 0.05], [0.6, 0, 0.8], 0.6, 0.9),
    },
    {
        name: "a level pole, a swing cut's mirror image",
        at: SILK_FIGURES_PER_ROW * 2 + 5,
        ...SWING,
        phase: 0.3,
        pose: poseOf([1, 0, 0], [1.3, -0.5, 0.2], [0, 0, 1], 1.3, SWING.header),
    },
    {
        name: "a swing flag held straight out, its pole past the reach",
        at: SILK_FIGURES_PER_ROW * 2 + 6,
        ...SWING,
        phase: 1.7,
        pose: poseOf([1, 0, 0], [1.2, -1.81, 0], [0, 0, 1], 1.2, SWING.header),
    },
    {
        name: "a swing flag held straight out, on the other side",
        at: SILK_FIGURES_PER_ROW * 2 + 7,
        ...SWING,
        phase: 1.7,
        pose: poseOf(
            [-1, 0, 0],
            [-1.2, -1.81, 0.2],
            [0, 0, 1],
            1.2,
            SWING.header,
        ),
    },
];

/** Whether the shader's floats `got` are the TypeScript's points, normals and places on the flat silk. */
function agrees(
    got: number[],
    want: { where: string; p: number[]; n: number[]; flat: number[] }[],
): void {
    expect(got).toHaveLength(want.length * WRITES);
    want.forEach(({ where, p, n, flat }, i) => {
        const g = got.slice(i * WRITES, (i + 1) * WRITES);
        const off = Math.hypot(g[0] - p[0], g[1] - p[1], g[2] - p[2]);
        expect(off, where).toBeLessThan(1e-3);
        const cos = g[3] * n[0] + g[4] * n[1] + g[5] * n[2];
        expect(cos, where).toBeGreaterThan(0.9986);
        expect(g[6], where).toBeCloseTo(flat[0], 4);
        expect(g[7], where).toBeCloseTo(flat[1], 4);
    });
}

/** Says why the check can't run here. In CI it fails instead: only this test compares the two. */
function skipped(why: string): void {
    if (process.env.CI) throw new Error(`the silk shaders didn't run: ${why}`);
    // eslint-disable-next-line no-console -- a skipped check should say why
    console.warn(`silkShaders.test.ts skipped: ${why}`);
}

describe("the silks' shaders, run", () => {
    let browser: Browser | null = null;
    let page: Page | null = null;
    let unavailable = "";

    beforeAll(async () => {
        try {
            browser = await chromium.launch({
                args: [
                    "--use-gl=angle",
                    "--use-angle=swiftshader",
                    "--enable-unsafe-swiftshader",
                    "--ignore-gpu-blocklist",
                ],
            });
            page = await browser.newPage();
        } catch (e) {
            // only this test compares the two: CI must not pass without it
            if (process.env.CI) throw e;
            unavailable = `no Chromium to run the shader in: ${String(e).split("\n")[0]}`;
        }
    }, 60000);
    afterAll(async () => {
        await browser?.close();
    }, 60000);

    it.for(["high", "low"] as const)(
        "puts every point where the TypeScript does, at %s quality",
        { timeout: 60000 },
        async (quality, ctx) => {
            const assets = await stageAssets();
            const net = silkNetFor(quality);
            const floats = silkNetTexels(net) * 4;
            const rows = 3;
            const data = new Float32Array(SILK_NETS_PER_ROW * rows * floats);
            // other numbers in every other texel, so a wrong place reads wrong ones
            for (let k = 0; k < data.length; k++) data[k] = 3 + (k % 17);
            const points: number[] = [];
            const sizes: number[] = [];
            const silks = CASES.map((c) => {
                const stage = new SilkStage({ assets, quality, ...c.stage });
                stage.set(c.count);
                const { nets, meshes } = stage.bodies.silkSet!;
                const i = c.silk ?? 0;
                const from = i * floats;
                data.set(
                    nets!.data.subarray(from, from + floats),
                    c.at * floats,
                );
                const a = meshes[0].geometry.attributes.aSilk.array;
                const [fly, header, mirror] = Array.from(a).slice(i * 4);
                stage.dispose();
                const cut = c.cut ? silkCutIndex(c.cut) : 0;
                for (const u of US)
                    for (const v of VS) {
                        points.push(u, v, c.at, cut);
                        sizes.push(fly, header, mirror, 0);
                    }
                return { fly, header, mirror, cut };
            });
            expect(silks.at(-1)!.mirror).toBe(-1);
            const got = page
                ? await page.evaluate(runInPage, {
                      vertex: netVertex(quality),
                      points,
                      sizes,
                      data: Array.from(data),
                      width: SILK_NETS_PER_ROW * silkNetTexels(net),
                      height: rows,
                  })
                : unavailable;
            if (typeof got === "string") {
                skipped(got);
                ctx.skip();
                return;
            }
            const at = silks.flatMap(({ cut, ...size }, i) =>
                US.flatMap((u) =>
                    VS.map((v) => {
                        const p = [0, 0, 0];
                        const n = [0, 0, 0];
                        silkNetPoint(
                            u,
                            v,
                            { ...size, cut: PROFILES[cut] },
                            data,
                            CASES[i].at * floats,
                            net,
                            p,
                            n,
                        );
                        const where = `${CASES[i].name}, u ${u}, v ${v}`;
                        return {
                            where,
                            p,
                            n,
                            flat: silkPlanar(u, v, PROFILES[cut]),
                        };
                    }),
                ),
            );
            agrees(got, at);
        },
    );

    it(
        "puts every point of a figure's symbol where the TypeScript does",
        { timeout: 60000 },
        async (ctx) => {
            const floats = SILK_FIGURE_TEXELS * 4;
            const rows = 3;
            const data = new Float32Array(SILK_FIGURES_PER_ROW * rows * floats);
            for (let k = 0; k < data.length; k++) data[k] = 3 + (k % 17);
            const points: number[] = [];
            const sizes: number[] = [];
            const want = FIGURES.flatMap((f) => {
                const { fly, header, mirror, cut, pose, phase } = f;
                writeSilkFigure(data, f.at * floats, pose, phase);
                return US.flatMap((u) =>
                    VS.map((v) => {
                        points.push(u, v, f.at, cut);
                        sizes.push(fly, header, mirror, 0);
                        const p = [0, 0, 0];
                        const n = [0, 0, 0];
                        const size = {
                            fly,
                            header,
                            mirror,
                            cut: PROFILES[cut],
                        };
                        silkFigurePoint(u, v, size, pose, phase, p, n);
                        const where = `${f.name}, u ${u}, v ${v}`;
                        return {
                            where,
                            p,
                            n,
                            flat: silkPlanar(u, v, PROFILES[cut]),
                        };
                    }),
                );
            });
            const got = page
                ? await page.evaluate(runInPage, {
                      vertex: figureVertex,
                      points,
                      sizes,
                      data: Array.from(data),
                      width: SILK_FIGURES_PER_ROW * SILK_FIGURE_TEXELS,
                      height: rows,
                  })
                : unavailable;
            if (typeof got === "string") {
                skipped(got);
                ctx.skip();
                return;
            }
            agrees(got, want);
        },
    );
});
