// cspell:ignore strided gltf ompose CUBICSPLINE
// Copies om-pose's marcher assets into the 3D View and packs its clips: one GLB per height class (one
// skeleton, every clip as an animation) instead of one GLB per clip.
//
// Two things shrink a pack to about a third, with nothing visible lost (checked through three's GLTFLoader
// before anything is written):
// - The still pose is stored once. A track that holds one value for a whole clip (the upper body, while
//   the legs move) is dropped when it matches the pack's still pose (the `__still` animation, within
//   STILL_TOLERANCE); the app puts it back on load (restoreStillPose in marcherAssets.ts).
// - Rotations are 16-bit (glTF normalized shorts): at most 1.5e-5 off per component, about 0.002°.
// Everything else (times, translations, scales) is copied byte for byte.
//
//   node scripts/view3d-assets/pack-om-pose.mjs <om-pose checkout>
//
// Run it from apps/desktop when the om-pose pin moves, then commit the result. Writes
// src/view3d/assets/om-pose/{bodies/*.glb, clips/clips-h<class>.glb, manifest.json, SOURCE.json} (the main clips
// with the winds' direction changes, om-pose `python -m ompose.turns`, not tracked there), and the crab step
// and its smooth reversals (om-pose `python -m ompose.crab` and `python -m ompose.crab_reverse`, not tracked there) to
// crab/{clips-h<class>.glb, manifest.json}, loaded only for a
// show with percussion. The direction changes at the other step sizes go to turns/{clips-h<class>.glb, manifest.json}
// (`--turns-only` repacks just those). Clips the manifest marks `mirror_of` aren't packed: the app mirrors them from their partner.
// See ADR 0010 D-7 and src/view3d/render/README.md.
import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import {
    restoreStillPose,
    STILL_POSE,
} from "../../src/view3d/window/performers/marchers/stillPose.ts";

// `--crab-only` repacks just crab/ (the crab step and its reversals) and leaves the rest of the folder, the main
// clips and the bodies, as they are: for a crab change when the rest was copied in by hand (SOURCE.json says so).
const crabOnly = process.argv.includes("--crab-only");
// `--turns-only` repacks just turns/ (the wind direction changes at every step size but 8-to-5, which ships with
// the main clips) and leaves the rest of the folder as it is.
const turnsOnly = process.argv.includes("--turns-only");
// `--clips-only` repacks just the main clips and their manifest (with the 8-to-5 direction changes) and leaves
// crab/, turns/ and the bodies as they are: for a change to the turns when the crab step isn't built.
const clipsOnly = process.argv.includes("--clips-only");
const src = path.resolve(
    process.argv.slice(2).find((a) => !a.startsWith("--")) ?? "",
);
if (!fs.existsSync(path.join(src, "out/body/manifest.json")))
    throw new Error(
        "usage: pack-om-pose.mjs <om-pose checkout> [--crab-only | --turns-only | --clips-only]",
    );
const dest = path.resolve("src/view3d/assets/om-pose");
const animDir = path.join(src, "out/body");
const baseManifest = JSON.parse(
    fs.readFileSync(path.join(animDir, "manifest.json"), "utf8"),
);
// The wind players' direction changes (om-pose `python -m ompose.turns`, not tracked there): the 8-to-5 ones join
// the main clips, the other sizes go to turns/ (`mainTurn`). Every show loads both.
const mainTurn = (c) =>
    /(^|\D)8to5/.test(c.from ?? "") && /(^|\D)8to5/.test(c.to ?? "");
const turnsManifestPath = path.join(animDir, "turns/manifest.json");
if ((!crabOnly || turnsOnly) && !fs.existsSync(turnsManifestPath))
    throw new Error(
        "no direction change clips: run `python -m ompose.turns` in om-pose first",
    );
const manifest = {
    ...baseManifest,
    clips:
        crabOnly || turnsOnly
            ? []
            : [
                  ...baseManifest.clips,
                  ...JSON.parse(
                      fs.readFileSync(turnsManifestPath, "utf8"),
                  ).clips.filter(mainTurn),
              ],
};

/** Height class (0.9 ... 1.1) to the file tag the app loads: h090 ... h110. */
export const classTag = (h) =>
    `h${String(Math.round(h * 100)).padStart(3, "0")}`;

function readGlb(file) {
    const b = fs.readFileSync(file);
    const jl = b.readUInt32LE(12);
    const json = JSON.parse(b.subarray(20, 20 + jl).toString("utf8"));
    const bin = b.subarray(20 + jl + 8, 20 + jl + 8 + b.readUInt32LE(20 + jl));
    return { json, bin };
}

const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

// The skeleton's structure (names, hierarchy), without rest transforms.
const structure = (nodes) =>
    JSON.stringify(nodes.map((n) => [n.name, n.children ?? []]));
const TRS = ["translation", "rotation", "scale"];

/** The pack's shared still pose: one animation of 2-key tracks the app copies into every clip that lacks them. */
const STILL = STILL_POSE;
/** How far (per component) a held value may be from the still pose and still be dropped. */
const STILL_TOLERANCE = 5e-5;
const SHORT = 32767;

// One source clip's channels, as floats, with each held channel's value (`held`, else null).
function readClip(clip, first, nodesKey) {
    const { json, bin } = readGlb(path.join(animDir, clip.file));
    if (structure(json.nodes) !== nodesKey)
        throw new Error(`${clip.name}: different skeleton`);
    if (json.animations.length !== 1)
        throw new Error(`${clip.name}: expected one animation`);
    const anim = json.animations[0];
    const animated = new Set(
        anim.channels.map((c) => `${c.target.node}.${c.target.path}`),
    );
    json.nodes.forEach((n, i) => {
        const restDiffers = TRS.some(
            (k) => JSON.stringify(n[k]) !== JSON.stringify(first.nodes[i][k]),
        );
        if (restDiffers && !TRS.every((k) => animated.has(`${i}.${k}`)))
            throw new Error(
                `${clip.name}: node ${n.name} has its own rest pose and isn't fully animated`,
            );
    });
    if (anim.name !== clip.name)
        throw new Error(`${clip.file}: animation is ${anim.name}`);
    const floats = (i) => {
        const a = json.accessors[i];
        if (a.componentType !== 5126 || a.sparse || a.normalized)
            throw new Error(`${clip.name}: unexpected accessor`);
        const size = COMPONENTS[a.type] * 4;
        const bv = json.bufferViews[a.bufferView];
        if (bv.byteStride && bv.byteStride !== size)
            throw new Error(`${clip.name}: strided data`);
        const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
        return {
            type: a.type,
            data: new Float32Array(
                Uint8Array.from(bin.subarray(start, start + a.count * size))
                    .buffer,
            ),
        };
    };
    const channels = anim.channels.map((c) => {
        const s = anim.samplers[c.sampler];
        const interpolation = s.interpolation ?? "LINEAR";
        if (interpolation === "CUBICSPLINE")
            throw new Error(`${clip.name}: cubic spline sampler`);
        const t = floats(s.input).data;
        const v = floats(s.output);
        const n = COMPONENTS[v.type];
        const held = v.data.every(
            (x, k) => Math.abs(x - v.data[k % n]) <= STILL_TOLERANCE,
        );
        return {
            target: c.target,
            interpolation,
            key: `${c.target.node}.${c.target.path}`,
            times: t,
            type: v.type,
            values: v.data,
            held: held ? v.data.subarray(0, n) : null,
        };
    });
    return { name: anim.name, channels };
}

// One class: the first clip's nodes, then every clip's samplers. Every clip must have the same skeleton
// structure. Their rest transforms differ by float noise (up to 1.9e-5 at commit 87cc16e8); that is checked
// to be harmless: a node whose rest transform differs from the first clip's must be animated in all of
// translation, rotation and scale, so the rest value never shows. Identical accessors are stored once;
// accessor data is pooled per element size.
function pack(clips) {
    const first = readGlb(path.join(animDir, clips[0].file)).json;
    const nodesKey = structure(first.nodes);
    const out = {
        asset: { version: "2.0", generator: "OpenMarch pack-om-pose.mjs" },
        scene: 0,
        scenes: first.scenes,
        nodes: first.nodes,
        animations: [],
        accessors: [],
        bufferViews: [],
        buffers: [],
    };
    const pools = new Map(); // element size -> { view, parts, bytes }
    const accessorByHash = new Map();
    const store = (meta, bytes) => {
        const size = bytes.length / meta.count;
        const hash = crypto
            .createHash("sha256")
            .update(JSON.stringify(meta))
            .update(bytes)
            .digest("hex");
        if (accessorByHash.has(hash)) return accessorByHash.get(hash);
        if (!pools.has(size))
            pools.set(size, { view: pools.size, parts: [], bytes: 0 });
        const pool = pools.get(size);
        out.accessors.push({
            ...meta,
            bufferView: pool.view,
            byteOffset: pool.bytes,
        });
        pool.parts.push(bytes);
        pool.bytes += bytes.length;
        accessorByHash.set(hash, out.accessors.length - 1);
        return out.accessors.length - 1;
    };
    const times = (t) =>
        store(
            {
                componentType: 5126,
                count: t.length,
                type: "SCALAR",
                min: [Math.min(...t)],
                max: [Math.max(...t)],
            },
            Buffer.from(t.buffer, t.byteOffset, t.byteLength),
        );
    // Rotations as normalized shorts; everything else as the source's floats.
    const values = (v, type, rotation) => {
        const count = v.length / COMPONENTS[type];
        if (!rotation)
            return store(
                { componentType: 5126, count, type },
                Buffer.from(v.buffer, v.byteOffset, v.byteLength),
            );
        const q = Int16Array.from(v, (x) =>
            Math.round(Math.max(-1, Math.min(1, x)) * SHORT),
        );
        return store(
            { componentType: 5122, normalized: true, count, type },
            Buffer.from(q.buffer),
        );
    };

    const read = clips.map((clip) => readClip(clip, first, nodesKey));

    // The still pose: each channel's first held value. A held channel at it is dropped.
    const still = new Map();
    for (const clip of read)
        for (const c of clip.channels)
            if (c.held && !still.has(c.key)) still.set(c.key, c);
    const atStill = (c) =>
        c.held &&
        c.held.every(
            (x, k) => Math.abs(x - still.get(c.key).held[k]) <= STILL_TOLERANCE,
        );
    const end = (c) => c.times[c.times.length - 1];
    const emit = (name, channels) => {
        const samplers = channels.map((c) => ({
            input: times(c.times),
            output: values(c.values, c.type, c.target.path === "rotation"),
            interpolation: c.interpolation,
        }));
        out.animations.push({
            name,
            samplers,
            channels: channels.map((c, i) => ({
                sampler: i,
                target: c.target,
            })),
        });
    };
    emit(
        STILL,
        [...still.values()].map((c) => ({
            ...c,
            times: new Float32Array([0, 1]),
            values: Float32Array.from([...c.held, ...c.held]),
        })),
    );
    for (const clip of read) {
        const kept = clip.channels.filter((c) => !atStill(c));
        // Keep the clip's length: if every channel left ends early, keep the dropped one that ends last.
        const duration = Math.max(...clip.channels.map(end));
        if (!kept.length || Math.max(...kept.map(end)) < duration)
            kept.push(clip.channels.find((c) => end(c) === duration));
        emit(clip.name, kept);
    }
    const parts = [];
    let offset = 0;
    for (const pool of [...pools.values()].sort((a, b) => a.view - b.view)) {
        out.bufferViews.push({
            buffer: 0,
            byteOffset: offset,
            byteLength: pool.bytes,
        });
        parts.push(...pool.parts);
        offset += pool.bytes; // every element is a multiple of 4 bytes, so views stay aligned
    }
    out.buffers.push({ byteLength: offset });
    const bin = Buffer.concat(parts);
    let json = Buffer.from(JSON.stringify(out), "utf8");
    json = Buffer.concat([
        json,
        Buffer.alloc((4 - (json.length % 4)) % 4, 0x20),
    ]);
    const chunk = (data, type) => {
        const h = Buffer.alloc(8);
        h.writeUInt32LE(data.length, 0);
        h.writeUInt32LE(type, 4);
        return [h, data];
    };
    const body = Buffer.concat([
        ...chunk(json, 0x4e4f534a),
        ...chunk(bin, 0x004e4942),
    ]);
    const header = Buffer.alloc(12);
    header.writeUInt32LE(0x46546c67, 0);
    header.writeUInt32LE(2, 4);
    header.writeUInt32LE(12 + body.length, 8);
    return Buffer.concat([header, body]);
}

const parse = (buf) =>
    new Promise((resolve, reject) =>
        new GLTFLoader().parse(
            buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
            "",
            resolve,
            reject,
        ),
    );
const sameBytes = (a, b) =>
    a.length === b.length &&
    Buffer.compare(
        Buffer.from(a.buffer, a.byteOffset, a.byteLength),
        Buffer.from(b.buffer, b.byteOffset, b.byteLength),
    ) === 0;
const near = (a, b) =>
    a.length === b.length &&
    a.every((x, i) => Math.abs(x - b[i]) <= STILL_TOLERANCE);

// Every track of every clip, as three loads it and the app restores it, must match the source file's: the
// same times and values within STILL_TOLERANCE, or for a held track, the same held value.
async function verify(packed, clips) {
    const loaded = new Map(
        restoreStillPose((await parse(packed)).animations).map((a) => [
            a.name,
            a,
        ]),
    );
    let tracks = 0;
    for (const clip of clips) {
        const ref = (
            await parse(fs.readFileSync(path.join(animDir, clip.file)))
        ).animations[0];
        const got = loaded.get(clip.name);
        if (
            !got ||
            got.duration !== ref.duration ||
            got.tracks.length !== ref.tracks.length
        )
            throw new Error(`${clip.name}: missing or different after packing`);
        const byName = new Map(got.tracks.map((t) => [t.name, t]));
        for (const t of ref.tracks) {
            const q = byName.get(t.name);
            const n = t.getValueSize();
            // A held track reads the same whatever its keys and interpolation.
            const heldAt = (v, row) =>
                v.every((x, i) => Math.abs(x - row[i % n]) <= STILL_TOLERANCE);
            const same =
                q &&
                (heldAt(t.values, t.values)
                    ? heldAt(q.values, t.values)
                    : sameBytes(t.times, q.times) &&
                      t.getInterpolation() === q.getInterpolation() &&
                      near(t.values, q.values));
            if (!same)
                throw new Error(
                    `${clip.name}: track ${t.name} differs after packing`,
                );
            tracks++;
        }
    }
    return tracks;
}

const sha = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const commit = execFileSync("git", ["-C", src, "rev-parse", "HEAD"], {
    encoding: "utf8",
}).trim();
const dirty = execFileSync(
    "git",
    ["-C", src, "status", "--porcelain", "--", "assets/body-v4u", "out/body"],
    { encoding: "utf8" },
).trim();
if (dirty) throw new Error(`om-pose has uncommitted asset changes:\n${dirty}`);

const files = {};
const write = (rel, buf) => {
    fs.mkdirSync(path.dirname(path.join(dest, rel)), { recursive: true });
    fs.writeFileSync(path.join(dest, rel), buf);
    files[rel] = { bytes: buf.length, sha256: sha(buf) };
};

/**
 * The direction changes the main clips don't have (every size but 8-to-5): one GLB per height class and their
 * manifest. A clip the manifest marks `mirror_of` has no file: the app mirrors it from its partner.
 */
async function packTurns() {
    const turnClips = JSON.parse(
        fs.readFileSync(turnsManifestPath, "utf8"),
    ).clips.filter((c) => !mainTurn(c));
    const turnPacks = [];
    for (const h of [...new Set(turnClips.map((c) => c.height ?? 1))].sort()) {
        const clips = turnClips.filter(
            (c) => (c.height ?? 1) === h && !c.mirror_of,
        );
        const packed = pack(clips);
        const tracks = await verify(packed, clips);
        turnPacks.push({ rel: `turns/clips-${classTag(h)}.glb`, packed });
        console.log(
            `turns ${classTag(h)}: ${clips.length} clips, ${tracks} tracks match, ${(packed.length / 1e6).toFixed(2)} MB`,
        );
    }
    const turnManifest = {
        ...JSON.parse(fs.readFileSync(turnsManifestPath, "utf8")),
        // a mirrored clip's travel is its partner's, x flipped: the app fills it in (`loadTurnsManifest`)
        clips: turnClips.map(({ file, label, ...c }) => {
            if (c.mirror_of) {
                delete c.root_x;
                delete c.root_z;
            }
            return c;
        }),
    };
    return () => {
        for (const { rel, packed } of turnPacks) write(rel, packed);
        write("turns/manifest.json", Buffer.from(JSON.stringify(turnManifest)));
    };
}
const TURNS_FROM = (at) =>
    `out/body/turns (generated by ompose.turns at ${at}) but 8-to-5, packed one GLB per height class (still pose once, 16-bit rotations); clips marked mirror_of have no file`;
if (turnsOnly) {
    const writeTurns = await packTurns();
    const sourcePath = path.join(dest, "SOURCE.json");
    const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
    fs.rmSync(path.join(dest, "turns"), { recursive: true, force: true });
    writeTurns();
    const listed = {};
    for (const [rel, f] of Object.entries(source.files))
        if (!rel.startsWith("turns/")) listed[rel] = f;
    Object.assign(listed, files);
    fs.writeFileSync(
        sourcePath,
        JSON.stringify(
            {
                ...source,
                from: {
                    ...source.from,
                    turnSizes: TURNS_FROM(`om-pose ${commit}`),
                },
                files: listed,
            },
            null,
            4,
        ) + "\n",
    );
    console.log(
        `wrote ${Object.keys(files).length} turn files to ${path.relative(process.cwd(), dest)} from om-pose ${commit}`,
    );
    process.exit(0);
}
const heights = [...new Set(manifest.clips.map((c) => c.height ?? 1))].sort();
const packs = [];
for (const h of heights) {
    const clips = manifest.clips.filter((c) => (c.height ?? 1) === h);
    const packed = pack(clips);
    const tracks = await verify(packed, clips);
    packs.push({ rel: `clips/clips-${classTag(h)}.glb`, packed });
    console.log(
        `${classTag(h)}: ${clips.length} clips, ${tracks} tracks match, ${(packed.length / 1e6).toFixed(2)} MB`,
    );
}
if (clipsOnly) {
    const sourcePath = path.join(dest, "SOURCE.json");
    const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
    for (const { rel, packed } of packs) write(rel, packed);
    write("manifest.json", Buffer.from(JSON.stringify(manifest)));
    fs.writeFileSync(
        sourcePath,
        JSON.stringify(
            {
                ...source,
                from: {
                    ...source.from,
                    clips: `out/body/animations/*.glb at om-pose ${commit}, packed one GLB per height class (still pose once, 16-bit rotations)`,
                    turns: `out/body/turns at 8-to-5 (generated by ompose.turns at om-pose ${commit}), packed with the main clips`,
                },
                files: { ...source.files, ...files },
            },
            null,
            4,
        ) + "\n",
    );
    console.log(
        `wrote ${Object.keys(files).length} clip files to ${path.relative(process.cwd(), dest)} from om-pose ${commit}`,
    );
    process.exit(0);
}
const writeTurns = crabOnly ? null : await packTurns();
const crabManifestPath = path.join(animDir, "crab/manifest.json");
if (!fs.existsSync(crabManifestPath))
    throw new Error(
        "no crab clips: run `python -m ompose.crab` in om-pose first",
    );
// The smooth crab reversals (om-pose `python -m ompose.crab_reverse`, not tracked there) join the crab clips.
const reverseManifestPath = path.join(animDir, "crab-reverse/manifest.json");
if (!fs.existsSync(reverseManifestPath))
    throw new Error(
        "no crab reversal clips: run `python -m ompose.crab_reverse` in om-pose first",
    );
const crabStep = JSON.parse(fs.readFileSync(crabManifestPath, "utf8"));
const crabManifest = {
    ...crabStep,
    clips: [
        ...crabStep.clips,
        ...JSON.parse(fs.readFileSync(reverseManifestPath, "utf8")).clips,
    ],
};
for (const h of [
    ...new Set(crabManifest.clips.map((c) => c.height ?? 1)),
].sort()) {
    // crab right's loops and halts, and crab right into left, are crab left's mirrored (`mirror_of`): they have no file
    const clips = crabManifest.clips.filter(
        (c) => (c.height ?? 1) === h && c.file,
    );
    const packed = pack(clips);
    const tracks = await verify(packed, clips);
    packs.push({ rel: `crab/clips-${classTag(h)}.glb`, packed });
    console.log(
        `crab ${classTag(h)}: ${clips.length} clips, ${tracks} tracks match, ${(packed.length / 1e6).toFixed(2)} MB`,
    );
}
const CRAB_FROM = (at) =>
    `out/body/crab and out/body/crab-reverse (generated by ompose.crab and ompose.crab_reverse at ${at}), joined and packed one GLB per height class (still pose once, 16-bit rotations)`;
if (crabOnly) {
    // Keep everything outside crab/ and the rest of SOURCE.json as they are.
    const sourcePath = path.join(dest, "SOURCE.json");
    const source = JSON.parse(fs.readFileSync(sourcePath, "utf8"));
    fs.rmSync(path.join(dest, "crab"), { recursive: true, force: true });
    for (const { rel, packed } of packs) write(rel, packed);
    write("crab/manifest.json", Buffer.from(JSON.stringify(crabManifest)));
    // crab/'s new entries take the old ones' place in the list
    const listed = {};
    for (const [rel, f] of Object.entries(source.files))
        if (!rel.startsWith("crab/")) listed[rel] = f;
        else if (!("crab/manifest.json" in listed))
            Object.assign(listed, files);
    Object.assign(listed, files);
    fs.writeFileSync(
        sourcePath,
        JSON.stringify(
            {
                ...source,
                from: {
                    ...source.from,
                    crab: CRAB_FROM(`om-pose ${commit}`),
                },
                files: listed,
            },
            null,
            4,
        ) + "\n",
    );
    console.log(
        `wrote ${Object.keys(files).length} crab files to ${path.relative(process.cwd(), dest)} from om-pose ${commit}`,
    );
    process.exit(0);
}
// The folder's LICENSE is the repository's, not om-pose's: keep it.
const licensePath = path.join(dest, "LICENSE");
const license = fs.existsSync(licensePath)
    ? fs.readFileSync(licensePath)
    : null;
fs.rmSync(dest, { recursive: true, force: true });
if (license) write("LICENSE", license);
for (const { rel, packed } of packs) write(rel, packed);
writeTurns();
// Only the body types the app draws (BODY_TYPES in src/view3d/core/marchers/looks.ts; looks.test.ts checks
// the two match): om-pose keeps older bodies the app no longer uses.
const BODY_TYPES = [
    "neutral-average",
    "feminine-slim",
    "feminine-average",
    "feminine-athletic",
    "feminine-full",
    "masculine-slim",
    "masculine-average",
    "masculine-athletic",
    "masculine-full",
];
for (const t of [...BODY_TYPES].sort())
    write(
        `bodies/${t}.glb`,
        fs.readFileSync(path.join(src, "assets/body-v4u", `${t}.glb`)),
    );
write("manifest.json", Buffer.from(JSON.stringify(manifest)));
write("crab/manifest.json", Buffer.from(JSON.stringify(crabManifest)));
fs.writeFileSync(
    path.join(dest, "SOURCE.json"),
    JSON.stringify(
        {
            source: "https://github.com/OpenMarch/om-pose",
            commit,
            from: {
                bodies: "assets/body-v4u/<BODY_TYPES>.glb",
                clips: "out/body/animations/*.glb, packed one GLB per height class (still pose once, 16-bit rotations)",
                manifest:
                    "out/body/manifest.json and out/body/turns/manifest.json, joined",
                turns: "out/body/turns at 8-to-5 (generated by ompose.turns at this commit), packed with the main clips",
                turnSizes: TURNS_FROM("this commit"),
                crab: CRAB_FROM("this commit"),
            },
            license:
                "Not under the app's license (see LICENSE): the clips are in the counsel gate (lawyer Q3); the meshes take CC0 1.0 once Q3 is answered and om-pose adopts a license upstream (ADR 0010 D-7, D-21)",
            files,
        },
        null,
        4,
    ) + "\n",
);
console.log(
    `wrote ${Object.keys(files).length} files to ${path.relative(process.cwd(), dest)} from om-pose ${commit}`,
);
