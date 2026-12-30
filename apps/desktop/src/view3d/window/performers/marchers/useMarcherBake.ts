/**
 * The bake the marchers draw from: sampled on the motion worker
 * (`motion.worker.ts`) where there is one, else on this thread in the render
 * that asks for it, which holds the window still for a second or more on a
 * large show.
 *
 * While the worker samples, the last bake stays (`waiting`), so the caller
 * goes on drawing what it drew before. That's only right while the last bake
 * can stand in for the next one (`OffThreadBake.keep`); when it can't, or
 * when the worker refuses or has failed, the bake is made here. So is the
 * first one: it's the small one a window opens with, and the performers come
 * a second or two sooner than from a worker that is still loading.
 *
 * The last bake also stays while `hold`: what else the next bodies need isn't
 * ready yet (their uniforms' art).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
    BakeRowWriter,
    finishBake,
    type ChannelBake,
} from "@/view3d/render/channelBake";
import { bakeJobData, type BakeJob } from "./bakeClips";
import type { MarcherAssets } from "./clipSet";
import type { MotionClient } from "./motionClient";

/** Where to bake off this thread, and when the last bake may stand in meanwhile. */
export interface OffThreadBake {
    motion: Pick<MotionClient, "bake">;
    /**
     * Whom the bodies are of, the WebGL context they're on and the flags'
     * designs. A bake made under another value can't stand in: its slots are
     * other performers', its texture went blank with its context, or its
     * silks name designs the flags' texture no longer holds.
     */
    keep: string;
}

/** One bake asked for: a new object whenever anything in it changes. */
interface Asked extends BakeJob {
    assets: MarcherAssets;
}

function logBake(bake: ChannelBake, ms: number, where: string): void {
    const { feet, horn } = bake.layout.channels;
    // eslint-disable-next-line no-console -- the bake size and time are the main cost to watch
    console.info(
        `3D View: baked ${Object.keys(bake.rows).length} rows ` +
            `(Feet ${feet.rows} texture rows, Horn ${horn.rows}), ` +
            `${bake.layout.width} texels wide, ` +
            `${(bake.bytes / 1e6).toFixed(1)} MB, in ` +
            `${ms.toFixed(0)} ms ${where}; ` +
            `${bake.layout.rowsPerColumn} rows a column, ` +
            `${(bake.cpuBytes / 1e6).toFixed(1)} MB kept on the CPU (${bake.cpuCopy}), ` +
            `room for ${bake.layout.pool?.starts.length ?? 0} direction changes`,
    );
}

/** The texture and the rest around `data`, on the bodies' own rig. */
function finish(
    assets: MarcherAssets,
    data: ReturnType<typeof bakeJobData>,
): ChannelBake {
    const first = assets.bodies.values().next().value!;
    return finishBake(data, new BakeRowWriter(first.scene));
}

function bakeHere(asked: Asked): ChannelBake {
    const t0 = performance.now();
    const bake = finish(asked.assets, bakeJobData(asked.assets, asked));
    logBake(bake, performance.now() - t0, "on the render thread");
    return bake;
}

/** What the worker made of a bake: null where it couldn't. */
interface Answer {
    to: Asked;
    bake: ChannelBake | null;
}

/** Asks `motion` for `asked`, while there is one, and gives its answer unless a newer one replaced it. */
function useWorkerBake(
    asked: Asked | null,
    motion: OffThreadBake["motion"] | undefined,
    onAnswer: (answer: Answer) => void,
): void {
    useEffect(() => {
        if (!asked?.assets.spec || !motion) return;
        const { limits, cpuCopy, keep, pool } = asked.options;
        const t0 = performance.now();
        let live = true;
        const { reply, cancel } = motion.bake({
            spec: asked.assets.spec,
            job: {
                namesKey: asked.namesKey,
                rowsKey: asked.rowsKey,
                hornKey: asked.hornKey,
                foot: asked.foot,
                options: { limits, cpuCopy, keep, pool },
            },
        });
        reply
            .then((data) => {
                if (!live) return;
                const bake = finish(asked.assets, data);
                logBake(bake, performance.now() - t0, "on the motion worker");
                onAnswer({ to: asked, bake });
            })
            .catch((error: unknown) => {
                if (!live) return;
                // eslint-disable-next-line no-console -- say why the bake came back to this thread
                console.warn(
                    "3D View: the motion worker couldn't bake; baking on the render thread",
                    error,
                );
                onAnswer({ to: asked, bake: null });
            });
        return () => {
            live = false;
            cancel();
        };
    }, [asked, motion, onAnswer]);
}

export function useMarcherBake(
    assets: MarcherAssets | null,
    job: BakeJob,
    offThread: OffThreadBake | null,
    hold = false,
): { bake: ChannelBake | null; waiting: boolean } {
    const { namesKey, rowsKey, hornKey, foot, options } = job;
    const asked = useMemo<Asked | null>(
        () =>
            assets && namesKey
                ? { assets, namesKey, rowsKey, hornKey, foot, options }
                : null,
        [assets, namesKey, rowsKey, hornKey, foot, options],
    );
    const [answer, setAnswer] = useState<Answer | null>(null);
    const answered = answer !== null && answer.to === asked;
    /** The bake returned last, and whom it was for. */
    const shown = useRef<{ bake: ChannelBake; keep: string } | null>(null);
    // Once a bake is to be made here it stays so: an answer that comes later is too late
    const madeHere = useRef<Asked | null>(null);
    if (asked && madeHere.current !== asked) {
        const cantStandIn = shown.current?.keep !== offThread?.keep;
        const ready = answered && answer.bake !== null;
        const refused = answered && answer.bake === null;
        if (
            !offThread ||
            !asked.assets.spec ||
            refused ||
            (!ready && cantStandIn)
        )
            madeHere.current = asked;
    }
    const here = madeHere.current === asked;
    const baked = useMemo(
        () => (here && asked ? bakeHere(asked) : null),
        [here, asked],
    );

    useWorkerBake(here ? null : asked, offThread?.motion, setAnswer);

    const made = here ? baked : answered ? answer.bake : null;
    const waiting =
        asked !== null &&
        offThread !== null &&
        ((!here && !answered) ||
            (hold && shown.current?.keep === offThread.keep));
    const bake = waiting ? (shown.current?.bake ?? null) : made;
    // a bake that only stands in keeps the value it was made under
    if (!bake) shown.current = null;
    else if (!waiting) shown.current = { bake, keep: offThread?.keep ?? "" };
    useBakeTextures(bake, made);
    return { bake, waiting };
}

/**
 * Lets go of every bake's texture once it's neither drawn nor `made` to be
 * drawn next: one held back (`hold`) can be replaced, or the view closed,
 * before it ever was.
 */
function useBakeTextures(
    drawn: ChannelBake | null,
    made: ChannelBake | null,
): void {
    const kept = useRef(new Set<ChannelBake>());
    useEffect(() => {
        for (const bake of kept.current) {
            if (bake === drawn || bake === made) continue;
            bake.texture.dispose();
            kept.current.delete(bake);
        }
        if (drawn) kept.current.add(drawn);
        if (made) kept.current.add(made);
    }, [drawn, made]);
    useEffect(() => {
        const bakes = kept.current;
        return () => {
            for (const bake of bakes) bake.texture.dispose();
            bakes.clear();
        };
    }, []);
}
