import { expect } from "vitest";
import { asc } from "drizzle-orm";
import { DbConnection, describeDbTests, schema } from "@/test/base";
import {
    byTagAppearancePriority,
    _calculateMapAllTagAppearanceIdsByPageId,
} from "@/services/appearance/tagAppearancePages";
import { performUndo } from "../history";
import {
    carryTagAppearance,
    createTagAppearances,
    createTags,
    getTagAppearances,
    updateTagAppearances,
} from "../tag";

/** By page, the shapes of the tags' looks in the order they're drawn, each with its tag */
async function drawn(db: DbConnection, pageIds: number[]) {
    const all = await getTagAppearances({ db });
    const ids = _calculateMapAllTagAppearanceIdsByPageId({
        tagAppearances: all,
        pagesInOrder: pageIds.map((id) => ({ id })),
    });
    return pageIds.map((page) =>
        all
            .filter((a) => ids.get(page)!.has(a.id))
            .sort(byTagAppearancePriority)
            .map((a) => `${a.tag_id} ${a.shape_type} ${a.label_visible}`),
    );
}

const pagesOf = async (db: DbConnection) =>
    (
        await db
            .select()
            .from(schema.pages)
            .orderBy(asc(schema.pages.start_beat))
            .all()
    ).map((p) => p.id);

const SHAPES = ["square", "triangle", "x"] as const;

describeDbTests("carryTagAppearance", (it) => {
    it("changes nothing drawn on any page, however the tags' looks start and stack", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = (await pagesOf(db)).slice(0, 4);
        const tags = await createTags({
            db,
            newTags: [{ name: "a" }, { name: "b" }, { name: "c" }],
        });
        // Every start page for three tags, in both orders of adding, with and without a priority
        for (const starts of [0, 1, 2, 3].flatMap((a) =>
            [0, 1, 2, 3].flatMap((b) => [0, 2].map((c) => [a, b, c])),
        ))
            for (const priorities of [
                [0, 0, 0],
                [1, 0, 1],
                [0, 2, 1],
            ]) {
                await db.delete(schema.tag_appearances);
                for (const [i, tag] of tags.entries()) {
                    const [made] = await createTagAppearances({
                        db,
                        newItems: [
                            {
                                tag_id: tag.id,
                                start_page_id: pages[starts[i]!]!,
                                shape_type: SHAPES[i]!,
                            },
                        ],
                    });
                    await db.run(
                        `UPDATE tag_appearances SET priority = ${priorities[i]}, label_visible = ${i % 2} WHERE id = ${made!.id}`,
                    );
                }
                const before = await drawn(db, pages);
                const all = await getTagAppearances({ db });
                for (const look of all) {
                    const from = pages.indexOf(look.start_page_id);
                    if (from === pages.length - 1) continue;
                    const added = await carryTagAppearance({
                        db,
                        appearanceId: look.id,
                        pageId: pages[from + 1]!,
                    });
                    expect(added.start_page_id).toBe(pages[from + 1]);
                    expect(
                        await drawn(db, pages),
                        `${starts} ${priorities} ${look.tag_id}`,
                    ).toEqual(before);
                }
            }
    });

    it("leaves a look added or dragged to the top later on top", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await pagesOf(db);
        const [a, b, c] = await createTags({
            db,
            newTags: [{ name: "a" }, { name: "b" }, { name: "c" }],
        });
        const looks = await createTagAppearances({
            db,
            newItems: [a!, b!].map((tag) => ({
                tag_id: tag.id,
                start_page_id: pages[0]!,
            })),
        });
        let last = looks[0]!;
        for (const page of [pages[1]!, pages[2]!])
            last = await carryTagAppearance({
                db,
                appearanceId: last.id,
                pageId: page,
            });
        const top = async () =>
            (await getTagAppearances({ db })).sort(byTagAppearancePriority)[0]!;
        const [added] = await createTagAppearances({
            db,
            newItems: [{ tag_id: c!.id, start_page_id: pages[2]! }],
        });
        expect((await top()).id).toBe(added!.id);
        // The list numbers what's on its page from 0 up
        await updateTagAppearances({
            db,
            modifiedItems: [
                { ...last, priority: 1 },
                { ...added!, priority: 0 },
            ],
        });
        expect((await top()).id).toBe(last.id);
    });

    it("is one step to undo, with the other looks' priorities", async ({
        db,
        marchersAndPages: _,
    }) => {
        const pages = await pagesOf(db);
        const [a, b] = await createTags({
            db,
            newTags: [{ name: "a" }, { name: "b" }],
        });
        const [look] = await createTagAppearances({
            db,
            newItems: [
                { tag_id: a!.id, start_page_id: pages[0]! },
                { tag_id: b!.id, start_page_id: pages[0]! },
            ],
        });
        const before = await getTagAppearances({ db });
        await carryTagAppearance({
            db,
            appearanceId: look!.id,
            pageId: pages[1]!,
        });
        expect((await getTagAppearances({ db })).length).toBe(3);
        await performUndo(db);
        const plain = (rows: typeof before) =>
            rows.map(({ updated_at: _u, ...row }) => row);
        expect(plain(await getTagAppearances({ db }))).toEqual(plain(before));
    });
});
