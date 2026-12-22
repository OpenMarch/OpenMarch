// TEMPORARY (see ../README.md). A short video of hair moving, from the hair page: guards marching, a
// turn into a new direction, a rifle 6 with the head going back to watch it, and a line of twelve.
// cspell:words libx movflags faststart
// usage (from apps/desktop, with `pnpm run view3d-web:dev` running; needs ffmpeg):
//   node view3d-web/hair/video.mjs --out hair.mp4 [--clips march,turn,toss,line]
//     [--url http://localhost:5173/hair/] [--strip 16 (a sheet of stills of each clip instead: .png)]
/* eslint-disable no-console -- a command-line script: it reports to the terminal */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const { chromium } = createRequire(path.join(here, "../../package.json"))(
    "playwright",
);
const args = process.argv.slice(2);
const opt = (name, def) => {
    const i = args.indexOf(`--${name}`);
    return i < 0 ? def : args[i + 1];
};
const url = opt("url", "http://localhost:5173/hair/");
const out = path.resolve(opt("out", "hair.mp4"));
const strip = Number(opt("strip", "0"));
const FPS = 30;
const BPM = 120;
const [W, H] = [1280, 720];
/** An 8-to-5 step, m. */
const STEP = 0.5715;

/** Positions count by count from legs of [counts, dx, dz] in steps. */
const walk = (x, z, legs) => {
    const at = [[x, z]];
    for (const [counts, dx, dz] of legs)
        for (let i = 0; i < counts; i++) {
            const [px, pz] = at[at.length - 1];
            at.push([px + dx * STEP, pz + dz * STEP]);
        }
    return at;
};
const LOOKS = [
    { style: "highPony", color: "auburn", tone: 0, body: "feminine-average" },
    { style: "braid", color: "honey", tone: 1, body: "feminine-athletic" },
    { style: "locs", color: "espresso", tone: 4, body: "masculine-athletic" },
    { style: "loose", color: "chestnut", tone: 2, body: "feminine-slim" },
];
const spread = (i, n, by) => (i - (n - 1) / 2) * by;

const CLIPS = {
    march: {
        title: "Marching: forward 8, hold 4",
        counts: 16,
        from: 0,
        to: 12.5,
        guards: LOOKS.map((g, i) => ({
            ...g,
            piece: "rifle",
            path: walk(spread(i, 4, 0.85), 0, [
                [1, 0, 0],
                [8, 0, 1],
                [7, 0, 0],
            ]),
            heading: [0],
        })),
        // beside and behind them
        camera: (c) => {
            const z = Math.min(Math.max(c - 1, 0), 8) * STEP;
            return { from: [2.6, 1.95, z - 4.2], at: [0.1, 1.4, z], fov: 25 };
        },
    },
    turn: {
        title: "Direction change: turn right at 5, about at 9",
        counts: 18,
        from: 0,
        to: 14.5,
        guards: LOOKS.map((g, i) => ({
            ...g,
            piece: "rifle",
            path: walk(spread(i, 4, 0.85), 0, [
                [1, 0, 0],
                [4, 0, 1],
                [4, 1, 0],
                [4, -1, 0],
                [5, 0, 0],
            ]),
            heading: [0, 0, 0, 0, 0, 90, 90, 90, 90, 270, 270, 270, 270, 270],
        })),
        camera: (c) => {
            const z = Math.min(Math.max(c - 1, 0), 4) * STEP;
            const x =
                Math.max(4 - Math.abs(Math.min(Math.max(c, 5), 13) - 9), 0) *
                STEP;
            return {
                from: [x + 1.2, 1.85, z - 5.6],
                at: [x, 1.42, z],
                fov: 22,
            };
        },
    },
    toss: {
        title: "Rifle 6, the head back to watch it (half speed)",
        counts: 14,
        from: 1.5,
        to: 10.5,
        slow: 2,
        guards: [LOOKS[0], LOOKS[2], LOOKS[3]].map((g, i) => ({
            ...g,
            piece: "rifle",
            path: [[spread(i, 3, 1.25), 0]],
            heading: [55],
            cues: [
                { from: 3, to: 9, value: "rifle.toss", settings: { turns: 6 } },
            ],
        })),
        camera: () => ({ from: [0, 1.7, 5.4], at: [0, 1.62, 0], fov: 20 }),
    },
    line: {
        title: "Twelve guards as the view draws them",
        counts: 26,
        from: 0,
        to: 21,
        guards: Array.from({ length: 12 }, (_, i) => ({
            id: 101 + i,
            piece: "rifle",
            path: walk(spread(i, 12, 0.72), 0, [
                [4, 0, 0],
                [8, 0, 1],
                [4, 0, 0],
                [4, 0, -1],
                [6, 0, 0],
            ]),
            heading: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 180],
        })),
        // along the line, from the front, then behind
        camera: (c) => {
            const z =
                Math.min(Math.max(c - 4, 0), 8) * STEP -
                Math.min(Math.max(c - 16, 0), 4) * STEP;
            const x = -2.3 + (4.6 * Math.min(c, 21)) / 21;
            return {
                from: [x * 1.25, 1.85, z + 5.6],
                at: [x, 1.4, z],
                fov: 24,
            };
        },
    },
};

const names = opt("clips", Object.keys(CLIPS).join(",")).split(",");
const browser = await chromium.launch({
    args: ["--use-gl=angle", "--ignore-gpu-blocklist"],
});
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hair-video-"));
const errors = [];
/** One clip on a page of its own: its frames, or its stills on one sheet. */
async function film(name) {
    const clip = CLIPS[name];
    const page = await browser.newPage();
    page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(url, { timeout: 120000 });
    await page.waitForFunction(() => window.hair, null, { timeout: 60000 });
    await page.evaluate(
        ([guards, counts, bpm]) => window.hair.cast(guards, { counts, bpm }),
        [clip.guards, clip.counts, BPM],
    );
    const frames = strip
        ? strip
        : Math.round(
              ((clip.to - clip.from) * 60 * FPS * (clip.slow ?? 1)) / BPM,
          );
    const [w, h] = strip ? [480, 270] : [W, H];
    for (let n = 0; n < frames; n++) {
        const count = clip.from + ((clip.to - clip.from) * n) / frames;
        const shot = await page.evaluate(
            async ([shot, w, h, title]) => {
                const image = new Image();
                image.src = window.hair.shot(shot, w, h);
                await image.decode();
                const c = document.createElement("canvas");
                c.width = w;
                c.height = h;
                const g = c.getContext("2d");
                g.drawImage(image, 0, 0);
                g.fillStyle = "#111827";
                g.font = `600 ${w / 46}px system-ui`;
                g.fillText(title, w / 60, w / 32);
                return c.toDataURL("image/jpeg", 0.93);
            },
            [
                { count, ...clip.camera(count) },
                w,
                h,
                strip ? `${name} ${count.toFixed(2)}` : clip.title,
            ],
        );
        fs.writeFileSync(
            path.join(dir, `${name}-${String(n).padStart(4, "0")}.jpg`),
            Buffer.from(shot.split(",")[1], "base64"),
        );
    }
    await page.close();
    const input = [
        "-y",
        "-v",
        "error",
        "-framerate",
        String(FPS),
        "-i",
        path.join(dir, `${name}-%04d.jpg`),
    ];
    if (strip) {
        const file = out.replace(/\.\w+$/, `-${name}.png`);
        execFileSync("ffmpeg", [
            ...input,
            "-vf",
            `tile=4x${Math.ceil(strip / 4)}`,
            "-frames:v",
            "1",
            file,
        ]);
        console.log(file);
    } else
        execFileSync("ffmpeg", [
            ...input,
            "-c:v",
            "libx264",
            "-pix_fmt",
            "yuv420p",
            "-crf",
            "19",
            path.join(dir, `${name}.mp4`),
        ]);
}
try {
    await Promise.all(names.map(film));
    if (!strip) {
        const list = path.join(dir, "list.txt");
        fs.writeFileSync(list, names.map((n) => `file '${n}.mp4'`).join("\n"));
        execFileSync("ffmpeg", [
            "-y",
            "-v",
            "error",
            "-f",
            "concat",
            "-safe",
            "0",
            "-i",
            list,
            "-c",
            "copy",
            "-movflags",
            "+faststart",
            out,
        ]);
        console.log(out);
    }
    if (errors.length) {
        console.log(`errors: ${errors.join(" | ")}`);
        process.exitCode = 1;
    }
} finally {
    await browser.close();
    fs.rmSync(dir, { recursive: true, force: true });
}
