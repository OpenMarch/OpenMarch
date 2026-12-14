import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import * as THREE from "three";
import type { Manifest } from "@/view3d/render/step-blend.js";
import type { BodyType } from "@/view3d/core/marchers/looks";
import type { LoadedBody } from "../marchers/marcherAssets";
import type { GlbClipPack } from "../marchers/glbClipPack";

import { useMarcherAssets } from "../marchers/useMarcherBodies";

const mockManifest: Manifest = {
    clips: [
        {
            name: "8to5",
            base: "8to5",
            height: 1,
            step_m: 0.5715,
            loop: true,
            root_x: [0, 0],
            root_z: [0, 0.5715],
        },
    ],
};

const mockTurnsManifest: Manifest = {
    clips: [
        {
            name: "place2_6to5__slideL6to5",
            base: "place2_6to5__slideL6to5",
            height: 1,
            step_m: 0,
            loop: false,
            root_x: [0, 0],
            root_z: [0, 0.5],
        },
    ],
};

/** A stand-in clip pack: the clips it was made with, by name. */
const fakePack = (clips: THREE.AnimationClip[]) =>
    ({
        get: (name: string) => clips.find((c) => c.name === name),
    }) as unknown as GlbClipPack;

const loadBodySet = vi.fn<() => Promise<Map<BodyType, LoadedBody>>>();
const loadManifest = vi.fn<() => Promise<Manifest>>();
const loadClassClipPack = vi.fn<() => Promise<GlbClipPack>>();
const loadCrabManifest = vi.fn<() => Promise<Manifest>>();
const loadCrabClipPack = vi.fn<() => Promise<GlbClipPack>>();
const loadTurnsManifest = vi.fn<() => Promise<Manifest>>();
const loadTurnClipPack = vi.fn<() => Promise<GlbClipPack>>();

vi.mock("../marchers/marcherAssets", async (importOriginal) => {
    const actual =
        await importOriginal<typeof import("../marchers/marcherAssets")>();
    return {
        ...actual,
        loadBodySet: () => loadBodySet(),
        loadManifest: () => loadManifest(),
        loadClassClipPack: () => loadClassClipPack(),
        loadCrabManifest: () => loadCrabManifest(),
        loadCrabClipPack: () => loadCrabClipPack(),
        loadTurnsManifest: () => loadTurnsManifest(),
        loadTurnClipPack: () => loadTurnClipPack(),
        areClipPacksReady: () => false,
    };
});

describe("useMarcherAssets lazy turns pack loading", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        const scene = new THREE.Group();
        const mesh = new THREE.SkinnedMesh();
        loadBodySet.mockResolvedValue(
            new Map<BodyType, LoadedBody>([
                ["neutral-average", { scene, mesh }],
            ]),
        );
        loadManifest.mockResolvedValue(mockManifest);
        loadClassClipPack.mockResolvedValue(
            fakePack([new THREE.AnimationClip("8to5", 1, [])]),
        );
        loadCrabManifest.mockResolvedValue({ clips: [] });
        loadCrabClipPack.mockResolvedValue(fakePack([]));
        loadTurnsManifest.mockResolvedValue(mockTurnsManifest);
        loadTurnClipPack.mockResolvedValue(
            fakePack([
                new THREE.AnimationClip("place2_6to5__slideL6to5", 0.5, []),
            ]),
        );
    });

    it("does not fetch the turns pack when turns is false", async () => {
        const { result } = renderHook(() =>
            useMarcherAssets([1], false, ["neutral-average"], undefined, false),
        );
        await waitFor(() => expect(result.current).not.toBeNull());
        expect(result.current?.hasTurns).toBe(false);
        expect(loadTurnsManifest).not.toHaveBeenCalled();
        expect(loadTurnClipPack).not.toHaveBeenCalled();
    });

    it("fetches the turns pack lazily when turns flips true without flashing null", async () => {
        let resolveTurns!: (m: Manifest) => void;
        loadTurnsManifest.mockReturnValue(
            new Promise<Manifest>((resolve) => {
                resolveTurns = resolve;
            }),
        );

        const { result, rerender } = renderHook(
            ({ turns }: { turns: boolean }) =>
                useMarcherAssets(
                    [1],
                    false,
                    ["neutral-average"],
                    undefined,
                    turns,
                ),
            { initialProps: { turns: false } },
        );
        await waitFor(() => expect(result.current).not.toBeNull());
        const initial = result.current!;
        expect(initial.hasTurns).toBe(false);
        expect(loadTurnsManifest).not.toHaveBeenCalled();

        // Request the turns pack: the same assets stay on screen while it loads
        rerender({ turns: true });
        expect(result.current).toBe(initial);
        await waitFor(() => expect(loadTurnsManifest).toHaveBeenCalledTimes(1));
        expect(loadTurnClipPack).toHaveBeenCalledTimes(1);
        expect(result.current).toBe(initial);

        resolveTurns(mockTurnsManifest);
        await waitFor(() => expect(result.current?.hasTurns).toBe(true));
        expect(
            result.current?.clips.get("place2_6to5__slideL6to5"),
        ).toBeDefined();
    });
});
