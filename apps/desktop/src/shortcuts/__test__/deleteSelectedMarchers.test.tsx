import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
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
import { performUndo } from "@/db-functions/history";
import { createItems } from "@/db-functions/items";
import { createMarchers, deleteMarchers } from "@/db-functions/marcher";
import DeleteMarchersDialog from "@/components/marcher/DeleteMarchersDialog";
import { MarcherFormContents } from "@/components/marcher/MarchersModal";
import { useDeleteMarchersActionHandler } from "@/shortcuts/handlers/useDeleteMarchersActionHandler";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import {
    actionDisabledReason,
    actionLabelNow,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { useDeleteMarchersDialogStore } from "@/stores/DeleteMarchersDialogStore";
import { setIsPlaying } from "@/stores/IsPlayingStore";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useShapeToolStore } from "@/shapes/tool/shapeToolStore";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";

/** Deleting the performers selected on the field (#727): Delete asks first, then they're gone. */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    // The edit form's lock switch measures itself, and jsdom has no ResizeObserver
    vi.stubGlobal(
        "ResizeObserver",
        class {
            observe() {}
            unobserve() {}
            disconnect() {}
        },
    );
    await tolgee.run();
});

afterEach(() => {
    act(() => {
        setIsPlaying(false);
        usePreviewModeStore.setState({ isPreview: false });
        useShapeToolStore.setState({ tool: null });
        useItemDrawingStore.getState().resetDrawingState();
        useTimelineSelectionStore.setState({ isolation: null });
        useDeleteMarchersDialogStore.getState().close();
        useSidebarModalStore.getState().setOpen(false);
    });
    cleanup();
    stopTimelineResolver();
    vi.restoreAllMocks();
});

function Handler(): null {
    useDeleteMarchersActionHandler();
    return null;
}

const SidebarContent = () => <>{useSidebarModalStore((s) => s.content)}</>;

const setUp = (ids: readonly number[], sidebar = false) =>
    setUpFeature(
        <>
            <ShortcutDispatcher />
            <Handler />
            <DeleteMarchersDialog />
            {sidebar && <SidebarContent />}
        </>,
        3,
        ids,
    );

const pressDelete = () =>
    fireEvent.keyDown(document.body, { key: "Delete", code: "Delete" });
const dialog = () => screen.queryByRole("alertdialog");
const button = (name: string) => screen.getByRole("button", { name });
const marcherIds = async (db: DbConnection) =>
    (await db.select().from(schema.marchers).all()).map((m) => m.id);

const createRiser = async (db: DbConnection) => {
    const [item] = await createItems({
        db,
        newItems: [
            {
                kind: "prop",
                name: "Riser",
                surfaceType: "platform",
                home: [40, 40],
                beatId: 1,
                geometry: {
                    outlineType: "rectangle",
                    width: 2.4,
                    depth: 1.2,
                    height: 0.4,
                },
            },
        ],
    });
    return item!.marcher_id;
};

describeDbTests("deleting the selected performers", (it) => {
    it("asks first, saying it's the whole show, and Cancel and Escape change nothing", async ({
        db,
        marchersAndPages,
    }) => {
        const [a, b] = marchersAndPages.expectedMarchers;
        await setUp([a!.id, b!.id]);
        const before = await marcherIds(db);

        pressDelete();
        expect(dialog()).toHaveTextContent("Delete 2 marchers from the show?");
        expect(dialog()).toHaveTextContent(
            `${a!.drill_prefix}${a!.drill_order}`,
        );
        expect(dialog()).toHaveTextContent("every page, not just this one");
        expect(dialog()).toHaveTextContent("This can be undone");
        fireEvent.click(button("Cancel"));
        expect(dialog()).toBeNull();

        pressDelete();
        fireEvent.keyDown(dialog()!, { key: "Escape" });
        await waitFor(() => expect(dialog()).toBeNull());
        expect(await marcherIds(db)).toEqual(before);
        expect(probed().selectedMarchers).toHaveLength(2);
    });

    it("deletes them, leaving a selected prop in the show and selected", async ({
        db,
        marchersAndPages,
    }) => {
        const prop = await createRiser(db);
        const victim = marchersAndPages.expectedMarchers[0]!.id;
        await setUp([victim, prop]);
        const before = await marcherIds(db);

        pressDelete();
        expect(dialog()).toHaveTextContent(
            "The props and equipment you selected stay.",
        );
        fireEvent.click(button("Delete"));

        await waitFor(() =>
            expect(probed().selectedMarchers.map((m) => m.id)).toEqual([prop]),
        );
        expect(await marcherIds(db)).toEqual(
            before.filter((id) => id !== victim),
        );
    });

    it("names only the first of a long selection", async ({
        db: _,
        marchersAndPages,
    }) => {
        const marchers = marchersAndPages.expectedMarchers;
        expect(marchers.length).toBeGreaterThan(13);
        await setUp(marchers.map((m) => m.id));
        pressDelete();
        expect(dialog()).toHaveTextContent(`and ${marchers.length - 12} more.`);
    });

    it("doesn't run with only a prop selected, while playing, in Preview, with a tool open or a move isolated", async ({
        db,
        marchersAndPages,
    }) => {
        const prop = await createRiser(db);
        await setUp([marchersAndPages.expectedMarchers[0]!.id]);
        const off = (change: () => void, back: () => void, reason: RegExp) => {
            act(change);
            expect(isActionEnabled("deleteSelectedMarchers")).toBe(false);
            expect(actionDisabledReason("deleteSelectedMarchers")).toMatch(
                reason,
            );
            pressDelete();
            expect(dialog()).toBeNull();
            act(back);
            expect(isActionEnabled("deleteSelectedMarchers")).toBe(true);
        };
        off(
            () => setIsPlaying(true),
            () => setIsPlaying(false),
            /Pause/,
        );
        off(
            () => usePreviewModeStore.setState({ isPreview: true }),
            () => usePreviewModeStore.setState({ isPreview: false }),
            /Preview/,
        );
        off(
            () => useShapeToolStore.setState({ tool: {} as never }),
            () => useShapeToolStore.setState({ tool: null }),
            /Finish/,
        );
        off(
            () => useItemDrawingStore.getState().setDrawingMode("rectangle"),
            () => useItemDrawingStore.getState().resetDrawingState(),
            /Finish/,
        );
        const editing = vi.spyOn(fieldEditMode, "isActive");
        off(
            () => void editing.mockReturnValue(true),
            () => void editing.mockReturnValue(false),
            /Finish/,
        );
        off(
            () =>
                useTimelineSelectionStore.setState({
                    isolation: {} as never,
                }),
            () => useTimelineSelectionStore.setState({ isolation: null }),
            /isolated/,
        );
        act(() => {
            probed().setSelectedMarchers(
                probed().marchers!.filter((m) => m.id === prop),
            );
        });
        expect(actionDisabledReason("deleteSelectedMarchers")).toMatch(/props/);
        act(() => {
            probed().setSelectedMarchers([]);
        });
        expect(isActionEnabled("deleteSelectedMarchers")).toBe(false);
    });

    it("doesn't ask again when the performer went another way and an undo brings them back", async ({
        db,
        marchersAndPages,
    }) => {
        const id = marchersAndPages.expectedMarchers[0]!.id;
        await setUp([id]);
        const reread = () =>
            act(() => harnessQueryClient()!.invalidateQueries());
        pressDelete();
        expect(dialog()).not.toBeNull();
        // As an agent's edit would, with the question open
        await deleteMarchers({ db, marcherIds: new Set([id]) });
        await reread();
        await waitFor(() => expect(dialog()).toBeNull());

        await performUndo(db);
        await reread();
        await waitFor(() =>
            expect(probed().marchers!.map((m) => m.id)).toContain(id),
        );
        expect(dialog()).toBeNull();
        expect(useDeleteMarchersDialogStore.getState().asked).toBeNull();
    });

    it("waits for a performer who was only just added", async ({
        db,
        marchersAndPages: _,
    }) => {
        await setUp([]);
        const [added] = await createMarchers({
            db,
            newMarchers: [
                { section: "Trumpet", drill_prefix: "Z", drill_order: 99 },
            ],
        });
        // Asked before the list of performers has them
        act(() => {
            useDeleteMarchersDialogStore
                .getState()
                .ask({ marcherIds: [added!.id], itemsStay: false });
        });
        expect(dialog()).toBeNull();
        await act(() => harnessQueryClient()!.invalidateQueries());
        await waitFor(() => expect(dialog()).not.toBeNull());
    });

    it("is named for who it deletes, and closes the edit form of a deleted performer", async ({
        db: _,
        marchersAndPages,
    }) => {
        const victim = marchersAndPages.expectedMarchers[0]!;
        act(() => {
            useSidebarModalStore
                .getState()
                .setContent(
                    <MarcherFormContents marcherIdToEdit={victim.id} />,
                    "marchers",
                );
        });
        await setUp([victim.id], true);
        expect(actionLabelNow("deleteSelectedMarchers")).toBe(
            `Delete ${victim.drill_prefix}${victim.drill_order}…`,
        );
        expect(screen.getByText("Edit Marcher")).toBeTruthy();

        act(() => void runAction("deleteSelectedMarchers"));
        fireEvent.click(button("Delete"));

        await waitFor(() =>
            expect(screen.queryByText("Edit Marcher")).toBeNull(),
        );
    });
});
