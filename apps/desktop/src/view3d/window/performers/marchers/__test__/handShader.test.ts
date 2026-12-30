// @vitest-environment node
// cspell:words highp swiftshader blocklist
/**
 * The hands' GLSL (`HAND_GLSL`) against its TypeScript (`bendHand`), by
 * running both: every vertex of the hand compiled in a headless Chromium's
 * WebGL2 and read back through transform feedback, for shapes from flat to
 * closed. Without a Chromium to launch it is skipped and says so.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { chromium, type Browser, type Page } from "playwright";
import {
    BLADE_HAND,
    BLOCK,
    HAND_GLSL,
    bendHand,
    handMesh,
    type HandShape,
} from "@/view3d/core/marchers/hand";

const VERTEX = /* glsl */ `#version 300 es
precision highp float;
${HAND_GLSL}
in vec3 aPosition;
in vec4 aBend;
in vec4 aHinge;
uniform vec4 uShape;
uniform float uSide;
out vec3 oPos;
void main() {
  oPos = bendHand(aPosition, aBend, aHinge, uShape, uSide);
  gl_Position = vec4(0.0, 0.0, 0.0, 1.0);
}`;

interface Run {
    vertex: string;
    positions: number[];
    bends: number[];
    hinges: number[];
    hands: { shape: number[]; side: number }[];
}

/** Bends the hand every way asked in the page: each hand's points, or why it couldn't. */
function runInPage(r: Run): number[][] | string {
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
    gl.transformFeedbackVaryings(program, ["oPos"], gl.INTERLEAVED_ATTRIBS);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
        throw new Error(`link: ${gl.getProgramInfoLog(program)}`);
    gl.useProgram(program);
    for (const [name, size, data] of [
        ["aPosition", 3, r.positions],
        ["aBend", 4, r.bends],
        ["aHinge", 4, r.hinges],
    ] as const) {
        const at = gl.getAttribLocation(program, name);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0);
    }
    const n = r.positions.length / 3;
    const feedback = gl.createBuffer();
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, feedback);
    gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, n * 12, gl.STATIC_READ);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, feedback);
    gl.enable(gl.RASTERIZER_DISCARD);
    return r.hands.map(({ shape, side }) => {
        gl.uniform4fv(gl.getUniformLocation(program, "uShape"), shape);
        gl.uniform1f(gl.getUniformLocation(program, "uSide"), side);
        gl.beginTransformFeedback(gl.POINTS);
        gl.drawArrays(gl.POINTS, 0, n);
        gl.endTransformFeedback();
        const out = new Float32Array(n * 3);
        gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, out);
        return Array.from(out);
    });
}

const SHAPES: HandShape[] = [
    BLADE_HAND,
    [0.12, 0, 0, 0],
    [0.35, -2.2, 0.2, 0.01],
    [BLOCK, 0.4, -0.3, 0.004],
    [0.86, 1.3, 0.1, 0.02],
    [1, -1.57, -0.436, 0.023],
];

/** Says why the check can't run here. In CI it fails instead: only this test compares the two. */
function skipped(why: string): void {
    if (process.env.CI) throw new Error(`the hands' shader didn't run: ${why}`);
    // eslint-disable-next-line no-console -- a skipped check should say why
    console.warn(`handShader.test.ts skipped: ${why}`);
}

describe("the hands' shader, run", () => {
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
            if (process.env.CI) throw e;
            unavailable = `no Chromium to run the shader in: ${String(e).split("\n")[0]}`;
        }
    }, 60000);
    afterAll(async () => {
        await browser?.close();
    }, 60000);

    it(
        "bends every vertex where the TypeScript does",
        { timeout: 60000 },
        async (ctx) => {
            const { positions, bends, hinges } = handMesh();
            const hands = SHAPES.flatMap((shape) =>
                ([1, -1] as const).map((side) => ({ shape, side })),
            );
            const got = page
                ? await page.evaluate(runInPage, {
                      vertex: VERTEX,
                      positions,
                      bends,
                      hinges,
                      hands: hands.map((h) => ({ ...h, shape: [...h.shape] })),
                  })
                : unavailable;
            if (typeof got === "string") {
                skipped(got);
                ctx.skip();
                return;
            }
            expect(got).toHaveLength(hands.length);
            type Args = Parameters<typeof bendHand>;
            hands.forEach(({ shape, side }, h) => {
                let worst = 0;
                for (let i = 0; i < positions.length / 3; i++) {
                    const want = bendHand(
                        positions.slice(i * 3, i * 3 + 3) as Args[0],
                        bends.slice(i * 4, i * 4 + 4) as Args[1],
                        hinges.slice(i * 4, i * 4 + 4) as Args[2],
                        shape,
                        side,
                    );
                    const g = got[h].slice(i * 3, i * 3 + 3);
                    worst = Math.max(
                        worst,
                        Math.hypot(...want.map((v, k) => v - g[k])),
                    );
                }
                expect(worst, `${shape} side ${side}`).toBeLessThan(1e-4);
            });
        },
    );
});
