// @vitest-environment node
/**
 * Live changes on the shipped assets: the same change om-pose builds
 * offline (`change_8to5__slideL8to5` is `body.change` between those loops)
 * comes out within a centimeter at every joint, traveling the same, and
 * ends exactly on its loops.
 */
import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { Manifest, ManifestClip } from "@/view3d/render/step-blend.js";
import { JOINTS, NJ } from "@/view3d/core/marchers/changeStep";
import type { LiveChangeRequest } from "@/view3d/core/marchers/planner";
import { restoreStillPose } from "../marchers/stillPose";
import {
    isLiveName,
    LiveChanges,
    LiveRig,
    liveName,
    parseLiveName,
} from "../marchers/liveChange";
import { ClipSet } from "../marchers/useMarcherBodies";

const ASSETS = path.resolve(__dirname, "../../../assets/om-pose");

const parse = (file: string) =>
    new Promise<{ scene: THREE.Group; animations: THREE.AnimationClip[] }>(
        (resolve, reject) => {
            const b = fs.readFileSync(path.join(ASSETS, file));
            new GLTFLoader().parse(
                b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength),
                "",
                resolve as never,
                reject,
            );
        },
    );

const request = (
    a: string,
    b: string,
    fromCount: 1 | 2,
    more: Partial<LiveChangeRequest> = {},
): LiveChangeRequest => ({
    a,
    a2: null,
    wa: 0,
    b,
    b2: null,
    wb: 0,
    yawA: 0,
    yawB: 0,
    fromCount,
    corner: false,
    ...more,
});

async function setup() {
    const body = await parse("bodies/neutral-average.glb");
    const clips = [
        ...restoreStillPose((await parse("clips/clips-h100.glb")).animations),
        ...restoreStillPose((await parse("crab/clips-h100.glb")).animations),
    ];
    const read = (f: string) =>
        (
            JSON.parse(fs.readFileSync(path.join(ASSETS, f), "utf8")) as {
                clips: ManifestClip[];
            }
        ).clips;
    const manifest: Manifest = {
        clips: [...read("manifest.json"), ...read("crab/manifest.json")],
    };
    const set = new ClipSet(clips, manifest);
    const live = new LiveChanges(body.scene, set, manifest);
    set.resolve = live.clipFor;
    const rig = new LiveRig(body.scene);
    rig.calibrate(set.get("8to5")!);
    const entry = (n: string) =>
        (manifest as { clips: ManifestClip[] }).clips.find(
            (c) => c.name === n,
        )!;
    return { set, live, rig, entry };
}

/** Names the change and builds it, as the scheduler does when it nears the playhead. */
const made = (live: LiveChanges, r: LiveChangeRequest, mirrored = false) => {
    const got = live.request(r, mirrored)!;
    live.build(got.name);
    return got;
};

describe("a live change's body", async () => {
    const { live, entry } = await setup();

    it("reads the landing ankle along each loop's travel", () => {
        expect(live.landingReach("slideL6to5")).toBeCloseTo(0.3305, 3);
        expect(live.landingReach("6to5")).toBeCloseTo(0.3305, 3);
        expect(live.landingReach("back6to5")).toBeCloseTo(0.381, 3);
    });

    it("goes straight from its place at the start to its place at the end", () => {
        const got = made(live, request("8to5", "crabL090_8to5", 1));
        const { root_x: x, root_z: z } = entry(got.name);
        const ex = x![x!.length - 1];
        const ez = z![z!.length - 1];
        // a turn of 90 degrees: the end is well off the old line
        expect(Math.abs(ex)).toBeGreaterThan(0.1);
        const off = x!.map(
            (v, i) => Math.abs(v * ez - z![i] * ex) / Math.hypot(ex, ez),
        );
        expect(Math.max(...off)).toBeLessThan(1e-4);
    });
});

describe("a live change the legs can't make straight", async () => {
    const { set, live, rig, entry } = await setup();

    it("goes straight before it rounds the corner", () => {
        // a crab reversal at 4-to-5: round the corner, the body went 57 cm out
        // along its line and back
        const got = made(live, request("crabR090_4to5", "crabL090_4to5", 1));
        expect(live.path.get(got.name)).toBe("straight");
        const { root_x: x, root_z: z } = entry(got.name);
        const far = Math.max(...x!.map((v, i) => Math.hypot(v, z![i])));
        expect(far).toBeLessThan(0.05);
    });

    it("keeps the planted foot from swinging out when it lets go early", () => {
        // At 4-to-5 the new crab has the planted (left) foot off the floor by
        // the end of the count. It went 20 cm back out behind the body on the
        // way, so it looked like the foot taking the step (owner, 2026-12-02).
        const got = made(live, request("crabR090_4to5", "crabL090_4to5", 1));
        const { root_x: x, root_z: z } = entry(got.name);
        const a = JOINTS.indexOf("l_ankle") * 3;
        const at = (k: number) => {
            const j = rig.sample(set.get(got.name)!, (k / 30) * 0.5, 0).joints;
            return [j[a] + x![k], j[a + 2] + z![k]];
        };
        let went = 0;
        for (let k = 1; k <= 30; k++)
            went += Math.hypot(
                at(k)[0] - at(k - 1)[0],
                at(k)[1] - at(k - 1)[1],
            );
        const far = Math.hypot(at(30)[0] - at(0)[0], at(30)[1] - at(0)[1]);
        expect(went).toBeLessThan(far * 1.3 + 0.05);
    });
});

describe("a live change", async () => {
    const { set, live, rig, entry } = await setup();
    // om-pose's `change_` clips follow the two moves' lines round the corner
    live.straight = false;

    it.each([
        ["8to5", "slideL8to5", 1],
        ["8to5", "slideL8to5", 2],
        ["back8to5", "8to5", 1],
        ["8to5", "marktime", 1],
    ] as const)(
        "is om-pose's own change from %s into %s (count %i)",
        (a, b, fc) => {
            const got = made(live, request(a, b, fc));
            const ref = `${fc === 2 ? "change2" : "change"}_${a}__${b}`;
            let worst = 0;
            for (let k = 0; k <= 30; k++) {
                const t = (k / 30) * 0.5;
                const x = rig.sample(set.get(got.name)!, t, 0).joints;
                const y = rig.sample(set.get(ref)!, t, 0).joints;
                for (let j = 0; j < NJ * 3; j++)
                    worst = Math.max(worst, Math.abs(x[j] - y[j]));
            }
            expect(worst).toBeLessThan(0.01);
            const mine = entry(got.name);
            const theirs = entry(ref);
            mine.root_x!.forEach((v, i) =>
                expect(v).toBeCloseTo(theirs.root_x![i], 3),
            );
            mine.root_z!.forEach((v, i) =>
                expect(v).toBeCloseTo(theirs.root_z![i], 3),
            );
        },
    );

    it("starts and ends exactly on its loops", () => {
        const got = made(live, request("crabL090_8to5", "crabL045_8to5", 2));
        const clip = set.get(got.name)!;
        const at = (c: THREE.AnimationClip, t: number) =>
            rig.sample(c, t, 0).joints;
        const close = (x: Float64Array, y: Float64Array) => {
            let m = 0;
            for (let j = 0; j < NJ * 3; j++)
                m = Math.max(m, Math.abs(x[j] - y[j]));
            return m;
        };
        expect(
            close(at(clip, 0), at(set.get("crabL090_8to5")!, 0.5)),
        ).toBeLessThan(1e-4);
        expect(
            close(at(clip, 0.5), at(set.get("crabL045_8to5")!, 0)),
        ).toBeLessThan(1e-4);
    });

    it("builds a right-foot move's mirrored partner by its name", () => {
        const name = liveName(
            request("8to5", "crabL045_8to5", 1, { yawA: 0.1 }),
        );
        const partner = name.replace("crabL", "crabR").replace("@L2", "@R2");
        expect(set.get(partner)).toBeDefined();
    });
});

describe("naming a change (fork #1682)", () => {
    it("names it without building it, and builds it when asked", async () => {
        const { live, set } = await setup();
        const got = live.request(request("8to5", "crabL090_8to5", 1))!;
        expect(got.name).toBe(liveName(request("8to5", "crabL090_8to5", 1)));
        expect(live.builds).toBe(0);
        expect(live.wasBuilt(got.name)).toBe(false);
        expect(live.build(got.name)).not.toBeNull();
        expect(live.builds).toBe(1);
        expect(live.wasBuilt(got.name)).toBe(true);
        expect(set.get(got.name)).toBeDefined();
        // kept: asking again builds nothing
        live.build(got.name);
        expect(live.builds).toBe(1);
    });

    it("keeps only the latest clips, and builds one let go again without a second manifest entry", async () => {
        const { live, set, entry } = await setup();
        live.keep = 1;
        const a = made(live, request("8to5", "crabL090_8to5", 1));
        const b = made(live, request("8to5", "crabL045_8to5", 1));
        expect(live.isKept(a.name)).toBe(false);
        expect(live.isKept(b.name)).toBe(true);
        const before = entry(a.name);
        // the clip set builds it again when a bake asks
        expect(set.get(a.name)).toBeDefined();
        expect(live.builds).toBe(3);
        expect(entry(a.name)).toBe(before);
        const all = (
            live as unknown as { manifest: { clips: { name: string }[] } }
        ).manifest.clips.filter((c) => c.name === a.name);
        expect(all).toHaveLength(1);
    });

    it("names a change that didn't hold up as well: its performers keep the swap wherever they're planned", async () => {
        const { live } = await setup();
        // no such loop: it can't be built
        const r = request("8to5", "noSuchLoop", 1);
        const got = live.request(r);
        expect(live.build(got.name)).toBeNull();
        expect(live.failed(got.name)).toBe(true);
        // planned again after the failure: the same name, the same swap
        expect(live.request(r).name).toBe(got.name);
        expect(live.builds).toBe(1);
        // asking to build it again doesn't try again
        expect(live.build(got.name)).toBeNull();
        expect(live.builds).toBe(1);
    });
});

describe("live changes built one after another", () => {
    it("come out the same whatever was built before them", async () => {
        const tracksOf = (set: ClipSet, name: string) =>
            set.get(name)!.tracks.map((t) => Array.from(t.values));
        const later = request("8to5", "crabL090_8to5", 1);
        const alone = await setup();
        const a = made(alone.live, later);
        // a turned change first: its leg turn scales the spine
        const after = await setup();
        made(after.live, request("8to5", "crabL045_8to5", 1, { yawA: 0.4 }));
        const b = made(after.live, later);
        expect(b.name).toBe(a.name);
        expect(tracksOf(after.set, b.name)).toEqual(
            tracksOf(alone.set, a.name),
        );
    });
});

describe("live change names", () => {
    it("say the request and read back", () => {
        const r = request("8to5", "slideL7to5", 2, {
            b2: "slideL8to5",
            wb: 0.3,
            yawA: (5 * Math.PI) / 180,
            corner: true,
        });
        const name = liveName(r);
        expect(name).toBe("live2_8to5@L2__slideL7to5+slideL8to5*0.3@0!c");
        expect(isLiveName(name)).toBe(true);
        expect(parseLiveName(name)).toEqual({
            ...r,
            yawA: (5 * Math.PI) / 180,
        });
        expect(isLiveName("place_8to5__slideL8to5")).toBe(false);
    });
});
