/**
 * Pictures performers wear (`PLS2` kind 2, named by a figure's `VIS2` record): the reader keeps
 * each performer's starting picture and the swaps after it, naming only pictures the package
 * holds, and the `.om` extras keep them by performer.
 */
import { describe, expect, it } from "vitest";
import { parseDrillPackage } from "../package";
import { drillShowToOm } from "../om/writeOm";
import { fileSizedPropsShow } from "./threeDzShows";
import { writeThreeDz, type Synth3dShow } from "./threeDzWriter";

const picture = (seed: number) =>
    Uint8Array.from({ length: 16 }, (_, i) => seed + i);

/**
 * {@link fileSizedPropsShow} with pictures on its performers: T1 and T2 wear `uniform.png` from
 * the start, T3 a picture the package doesn't hold, T4 none; T2 changes to `cape.png` on count 4.
 * The prop P1 still wears `tree.png`.
 */
function wornPicturesShow(): Synth3dShow {
    const source = fileSizedPropsShow();
    const [start] = source.settings!;
    const wears: Record<string, number> = { "1": 2, "2": 2, "3": 3 };
    return {
        ...source,
        settings: [
            {
                count: 0,
                records: start!.records.map((r) =>
                    wears[r.markerId!] === undefined
                        ? r
                        : { ...r, pictureSlot: wears[r.markerId!] },
                ),
            },
            { count: 4, records: [{ markerId: "2", pictureSlot: 4 }] },
        ],
        pictureSlots: [
            { slot: 1, name: "tree.png", kind: 1 },
            { slot: 2, name: "uniform.png", kind: 2 },
            { slot: 3, name: "missing.png", kind: 2 },
            { slot: 4, name: "cape.png", kind: 2 },
        ],
        images: [
            ...source.images!,
            { name: "uniform.png", filesKey: "props", bytes: picture(6) },
            { name: "cape.png", filesKey: "props", bytes: picture(7) },
        ],
    };
}

const read = async (source: Synth3dShow) =>
    parseDrillPackage(await writeThreeDz(source));

describe("pictures performers wear", () => {
    it("each performer keeps the picture they wear from the start, when the package holds it", async () => {
        const show = await read(wornPicturesShow());
        const worn = Object.fromEntries(
            show.performers.map((p) => [p.label, p.wornImage]),
        );
        expect(worn).toEqual({
            T1: "uniform.png",
            T2: "uniform.png",
            T3: undefined,
            T4: undefined,
        });
        for (const p of show.performers.filter((p) => !p.wornImage))
            expect(p).not.toHaveProperty("wornImage");
    });

    it("a later change of picture is a picture change on its count", async () => {
        const show = await read(wornPicturesShow());
        expect(
            (show.changes ?? []).filter((c) => c.kind === "picture"),
        ).toEqual([
            { kind: "picture", performerId: "2", count: 4, image: "cape.png" },
        ]);
    });

    it("a later change to a picture the package doesn't hold is left out", async () => {
        const source = wornPicturesShow();
        const show = await read({
            ...source,
            images: source.images!.filter((i) => i.name !== "cape.png"),
        });
        expect(
            (show.changes ?? []).filter((c) => c.kind === "picture"),
        ).toEqual([]);
    });

    it("going back to the picture worn before one that's left out is no change", async () => {
        const source = wornPicturesShow();
        const show = await read({
            ...source,
            settings: [
                ...source.settings!,
                { count: 6, records: [{ markerId: "2", pictureSlot: 2 }] },
            ],
            images: source.images!.filter((i) => i.name !== "cape.png"),
        });
        expect(show.performers.find((p) => p.id === "2")!.wornImage).toBe(
            "uniform.png",
        );
        expect(
            (show.changes ?? []).filter((c) => c.kind === "picture"),
        ).toEqual([]);
    });

    it("a prop the file turns later says so; one it doesn't, or barely, doesn't", async () => {
        const source = fileSizedPropsShow();
        const turned = async (facing: number) =>
            (
                await read({
                    ...source,
                    settings: [
                        ...source.settings!,
                        { count: 4, records: [{ markerId: "5", facing }] },
                    ],
                })
            ).props.find((p) => p.id === "5");
        expect(await turned(Math.PI / 2)).toHaveProperty(
            "propTurnsLater",
            true,
        );
        expect(await turned(0.001)).not.toHaveProperty("propTurnsLater");
        const still = (await read(source)).props;
        // Following travel is no turn, nor is a later facing that leaves that mode as it is
        const following = await read({
            ...source,
            settings: [
                ...source.settings!,
                { count: 4, records: [{ markerId: "5", facingMode: [0, 3] }] },
                {
                    count: 6,
                    records: [{ markerId: "5", facing: Math.PI / 2 }],
                },
            ],
        });
        still.push(...following.props);
        for (const p of still) expect(p).not.toHaveProperty("propTurnsLater");
    });

    it("a prop keeps its own picture, and no performer takes it", async () => {
        const show = await read(wornPicturesShow());
        expect(show.props.find((p) => p.id === "5")!.propImage).toBe(
            "tree.png",
        );
        expect(show.props.find((p) => p.id === "5")).not.toHaveProperty(
            "wornImage",
        );
    });

    it("the .om extras keep each written performer's picture by .om id, and the changes", async () => {
        const { extras } = drillShowToOm(await read(wornPicturesShow()));
        const omId = (sourceId: string) =>
            Number(
                Object.entries(extras.sourceIds).find(
                    ([, id]) => id === sourceId,
                )![0],
            );
        expect(extras.wornImages).toEqual({
            [omId("1")]: "uniform.png",
            [omId("2")]: "uniform.png",
        });
        expect(extras.changes!.filter((c) => c.kind === "picture")).toEqual([
            {
                kind: "picture",
                performerId: omId("2"),
                count: 4,
                image: "cape.png",
            },
        ]);
    });

    it("a show where nobody wears a picture writes no worn pictures", async () => {
        const { extras } = drillShowToOm(await read(fileSizedPropsShow()));
        expect("wornImages" in extras).toBe(false);
    });
});
