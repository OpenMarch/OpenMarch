import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { createItems, getItems, type NewItemArgs } from "@/db-functions/items";
import { addShowAssetInTransaction } from "@/db-functions/showAssets";
import { performUndo } from "@/db-functions/history";
import { createCues, getCues } from "@/db-functions/cues";
import { showAssetRefValue } from "@/showAssets/ref";
import { tableNamesToQueryKeys } from "@/hooks/queries/utils";
import SidebarModal from "@/components/sidebar/SidebarModal";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { propViewKey } from "@/items/propViewSettings";
import { openItemEditor } from "@/components/items/openItemEditor";
import { PropListContents } from "@/components/items/PropsModal";
import PropReplaceContents from "@/components/items/propReplace/PropReplaceContents";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";

/**
 * Change model, from a prop's Edit panel: the Model row, the picker with the show's imported
 * models, and the prop's model changed in place in one undo step.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/App", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
    // jsdom has no object URLs
    URL.createObjectURL ??= () => "blob:test";
    URL.revokeObjectURL ??= () => {};
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({ ...uiSettings, hiddenPropIds: {}, propNameOverrides: {} });
});

const PAGE = 1;

/** Stores a model asset as an import would, without running the import */
async function storeModel(
    db: DbConnection,
    name: string,
    sizeM: { width: number; depth: number; height: number },
    tag: number,
) {
    const { ref } = await db.transaction((tx) =>
        addShowAssetInTransaction({
            tx,
            asset: {
                kind: "model",
                name,
                parts: {
                    model: new Uint8Array([tag, 1]),
                    distant: new Uint8Array([tag, 2]),
                },
                sidecar: {
                    format: "openmarch-model/1",
                    sizeM,
                    plan: {},
                    facing: { front: "+z", turnDeg: 0 },
                },
            },
        }),
    );
    return showAssetRefValue(ref);
}

const box = (
    beatId: number,
    extra: Partial<NewItemArgs> = {},
): NewItemArgs => ({
    kind: "prop",
    name: "Box",
    surfaceType: "obstacle",
    home: [100, 100],
    beatId,
    geometry: {
        outlineType: "rectangle",
        width: 3,
        depth: 0.3,
        height: 2,
    },
    ...extra,
});

const firstBeat = async (db: DbConnection) =>
    (await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(schema.beats.position)
        .get())!.id;

/** Hides the prop and shows its name, as its eye and the Show names switch do */
const hideAndName = (item: Parameters<typeof propViewKey>[0]) => {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({
        ...uiSettings,
        hiddenPropIds: { [propViewKey(item)]: true },
        propNameOverrides: { [propViewKey(item)]: true },
    });
};
const displaySettings = () => {
    const { hiddenPropIds, propNameOverrides } =
        useUiSettingsStore.getState().uiSettings;
    return { hiddenPropIds, propNameOverrides };
};

/** Opens the prop's Edit panel, picks the model and presses Change model */
async function changeFromEditPanel(db: DbConnection, modelName: string) {
    await act(async () => openItemEditor((await getItems({ db }))[0]!));
    const row = await screen.findByTestId("prop-model-row");
    fireEvent.click(within(row).getByRole("button", { name: "Change model…" }));
    const picker = await screen.findByTestId("prop-replace");
    fireEvent.click(
        within(picker).getByRole("button", { name: new RegExp(modelName) }),
    );
    fireEvent.click(
        within(picker).getByRole("button", { name: "Change model" }),
    );
}

const refreshAfterUndo = () =>
    act(async () => {
        for (const queryKey of tableNamesToQueryKeys(
            new Set(["items", "item_geometry", "marchers"]),
        ))
            await harnessQueryClient()!.invalidateQueries({ queryKey });
    });

describeDbTests("Change model", (it) => {
    it("changes a prop's model in place from its Edit panel, and one undo brings the old one back", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const crate = await storeModel(
            db,
            "Crate",
            { width: 0.5, depth: 0.4, height: 1 },
            1,
        );
        const beat = await firstBeat(db);
        const [old] = await createItems({ db, newItems: [box(beat)] });
        // The prop's turn lives in its Facing cue (ADR 0015)
        await createCues({
            db,
            newCues: [
                {
                    type: "facing",
                    beatId: beat,
                    value: "builtin:facing.angle",
                    settings: { degrees: 30 },
                    marcherIds: [old!.marcher_id],
                },
            ],
        });
        const cuesBefore = await getCues({ db });
        await setUpFeature(<SidebarModal />, PAGE, []);
        await act(async () => openItemEditor((await getItems({ db }))[0]!));

        // The Model row: a block until it has a model
        const row = await screen.findByTestId("prop-model-row");
        expect(row).toHaveTextContent("Plain block");
        fireEvent.click(
            within(row).getByRole("button", { name: "Change model…" }),
        );

        // The picker: Import… and the show's models; Change model waits for a pick, and says so
        const picker = await screen.findByTestId("prop-replace");
        expect(picker).toHaveTextContent("Box");
        const change = within(picker).getByRole("button", {
            name: "Change model",
        });
        expect(change).toBeDisabled();
        expect(change).toHaveAccessibleDescription("Pick a model first.");
        expect(
            within(picker).getByRole("button", { name: "Import…" }),
        ).toBeTruthy();
        const tile = within(picker).getByRole("button", { name: /Crate/ });
        fireEvent.click(tile);
        expect(tile).toHaveAttribute("aria-pressed", "true");
        expect(change).toBeEnabled();
        expect(screen.queryByTestId("prop-replace-hint")).toBeNull();
        fireEvent.click(change);

        // The same prop, as tall as before, its Facing cue kept, selected, back in its Edit panel
        await waitFor(async () =>
            expect((await getItems({ db }))[0]!.model).toBe(crate),
        );
        const [changed] = await getItems({ db });
        expect(changed!.id).toBe(old!.id);
        expect(changed!.marcher_id).toBe(old!.marcher_id);
        const rows = await db.select().from(schema.item_geometry).all();
        expect(rows.map((r) => [r.width, r.depth, r.height])).toEqual([
            [1, 0.8, 2],
        ]);
        expect(await getCues({ db })).toEqual(cuesBefore);
        await waitFor(() =>
            expect(probed().selectedMarchers.map((m) => m.id)).toEqual([
                old!.marcher_id,
            ]),
        );
        await waitFor(() =>
            expect(screen.getByTestId("prop-model-row")).toHaveTextContent(
                "Crate",
            ),
        );

        // One undo: the old prop, still in the panel
        await performUndo(db);
        await refreshAfterUndo();
        expect(await getItems({ db })).toEqual([
            expect.objectContaining({ id: old!.id, model: null }),
        ]);
        await waitFor(() =>
            expect(screen.getByTestId("prop-model-row")).toHaveTextContent(
                "Plain block",
            ),
        );
    });

    it("keeps the prop's hidden and name settings, which are keyed by its id", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const crate = await storeModel(
            db,
            "Crate",
            { width: 0.5, depth: 0.4, height: 1 },
            1,
        );
        const [old] = await createItems({
            db,
            newItems: [box(await firstBeat(db))],
        });
        hideAndName(old!);
        const before = displaySettings();
        await setUpFeature(<SidebarModal />, PAGE, []);

        await changeFromEditPanel(db, "Crate");
        await waitFor(async () =>
            expect((await getItems({ db }))[0]!.model).toBe(crate),
        );
        expect((await getItems({ db }))[0]!.id).toBe(old!.id);
        expect(displaySettings()).toEqual(before);

        await performUndo(db);
        await refreshAfterUndo();
        expect((await getItems({ db }))[0]).toMatchObject({
            id: old!.id,
            model: null,
        });
        expect(displaySettings()).toEqual(before);
    });

    it("can't pick the model a prop already wears, and goes back without a change", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const crate = await storeModel(
            db,
            "Crate",
            { width: 0.5, depth: 0.4, height: 1 },
            1,
        );
        await storeModel(db, "Tower", { width: 1, depth: 1, height: 3 }, 2);
        await createItems({
            db,
            newItems: [box(await firstBeat(db), { model: crate })],
        });
        await setUpFeature(<SidebarModal />, PAGE, []);
        await act(async () => openItemEditor((await getItems({ db }))[0]!));

        const row = await screen.findByTestId("prop-model-row");
        await waitFor(() => expect(row).toHaveTextContent("Crate"));
        fireEvent.click(
            within(row).getByRole("button", { name: "Change model…" }),
        );
        const picker = await screen.findByTestId("prop-replace");
        expect(
            within(picker).getByRole("button", { name: /Crate/ }),
        ).toBeDisabled();
        expect(
            within(picker).getByRole("button", { name: /Tower/ }),
        ).toBeEnabled();

        fireEvent.click(within(picker).getByRole("button", { name: "Cancel" }));
        expect(await screen.findByTestId("prop-model-row")).toBeTruthy();
        expect((await getItems({ db }))[0]!.model).toBe(crate);
    });

    it("says why Change model is greyed out when every prop already wears the picked model", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const crate = await storeModel(
            db,
            "Crate",
            { width: 0.5, depth: 0.4, height: 1 },
            1,
        );
        const [prop] = await createItems({
            db,
            newItems: [box(await firstBeat(db), { model: crate })],
        });
        await setUpFeature(<SidebarModal />, PAGE, []);
        // Picked on the way in, as after importing a model the prop already wears
        act(() => {
            useSidebarModalStore
                .getState()
                .setContent(
                    <PropReplaceContents
                        itemIds={[prop!.id]}
                        onBack={() => {}}
                        picked={crate}
                    />,
                    "props",
                );
            useSidebarModalStore.getState().setOpen(true);
        });

        const picker = await screen.findByTestId("prop-replace");
        await waitFor(() => expect(picker).toHaveTextContent("Box"));
        expect(picker).not.toHaveTextContent("0 selected props");
        const change = within(picker).getByRole("button", {
            name: "Change model",
        });
        expect(change).toBeDisabled();
        expect(change).toHaveAccessibleDescription(
            "The prop already wears this model. Pick another.",
        );
    });

    it("counts only the selected props the picked model changes, and says which stay", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const crate = await storeModel(
            db,
            "Crate",
            { width: 0.5, depth: 0.4, height: 1 },
            1,
        );
        await storeModel(db, "Tower", { width: 1, depth: 1, height: 3 }, 2);
        const beat = await firstBeat(db);
        const props = await createItems({
            db,
            newItems: [
                box(beat),
                box(beat, { name: "Ramp", home: [200, 100], model: crate }),
                box(beat, { name: "Riser", home: [300, 100] }),
            ],
        });
        await setUpFeature(<SidebarModal />, PAGE, []);
        act(() => {
            probed().setSelectedMarchers(
                probed().marchers!.filter((m) =>
                    props.some((p) => p.marcher_id === m.id),
                ),
            );
        });
        act(() => {
            useSidebarModalStore
                .getState()
                .setContent(<PropListContents />, "props");
            useSidebarModalStore.getState().setOpen(true);
        });
        fireEvent.click(
            await screen.findByRole("button", { name: "Change model…" }),
        );
        const picker = await screen.findByTestId("prop-replace");
        expect(picker).toHaveTextContent("3 selected props");

        fireEvent.click(within(picker).getByRole("button", { name: /Tower/ }));
        expect(picker).toHaveTextContent("3 selected props");
        expect(picker).not.toHaveTextContent("already");

        // Ramp already wears Crate
        fireEvent.click(within(picker).getByRole("button", { name: /Crate/ }));
        expect(picker).toHaveTextContent("2 selected props");
        expect(picker).toHaveTextContent(
            "1 selected prop already wears it and stays as it is.",
        );
        fireEvent.click(
            within(picker).getByRole("button", { name: "Change model" }),
        );

        await waitFor(async () =>
            expect((await getItems({ db })).map((i) => i.model)).toEqual([
                crate,
                crate,
                crate,
            ]),
        );
        // The same items, in the same order
        expect((await getItems({ db })).map((i) => i.id)).toEqual(
            props.map((p) => p.id),
        );
    });

    it("changes every selected prop's model in one step from the props list", async ({
        db,
        marchersAndPages,
    }) => {
        expect(marchersAndPages).toBeDefined();
        const crate = await storeModel(
            db,
            "Crate",
            { width: 0.5, depth: 0.4, height: 1 },
            1,
        );
        const beat = await firstBeat(db);
        const props = await createItems({
            db,
            newItems: [
                box(beat),
                box(beat, { name: "Ramp", home: [200, 100] }),
            ],
        });
        await setUpFeature(<SidebarModal />, PAGE, []);
        act(() => {
            probed().setSelectedMarchers(
                probed().marchers!.filter((m) =>
                    props.some((p) => p.marcher_id === m.id),
                ),
            );
        });
        act(() => {
            useSidebarModalStore
                .getState()
                .setContent(<PropListContents />, "props");
            useSidebarModalStore.getState().setOpen(true);
        });

        fireEvent.click(
            await screen.findByRole("button", { name: "Change model…" }),
        );
        const picker = await screen.findByTestId("prop-replace");
        expect(picker).toHaveTextContent("2 selected props");
        fireEvent.click(within(picker).getByRole("button", { name: /Crate/ }));
        fireEvent.click(
            within(picker).getByRole("button", { name: "Change model" }),
        );

        await waitFor(async () =>
            expect((await getItems({ db })).map((i) => i.model)).toEqual([
                crate,
                crate,
            ]),
        );
        await performUndo(db);
        expect((await getItems({ db })).map((i) => i.model)).toEqual([
            null,
            null,
        ]);
    });
});
