/** The looks panel: who is picked, and what it asks the editor to store. */
import {
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import tolgee from "@/global/singletons/Tolgee";
import { marcherKeys } from "@/hooks/queries/useMarchers";
import { peopleKeys } from "@/hooks/queries/usePeople";
import { groupLooksKeys } from "@/hooks/queries/useGroupLooks";
import type { GroupLooks } from "@/view3d/core/marchers/groupLooks";
import type { PersonPicks } from "@/view3d/core/marchers/person";
import { defaultVenueForKit } from "@/view3d/core/venueSettings";
import { useView3dSyncStore } from "@/view3d/sync/view3dSyncStore";
import { useLooksStore } from "../../looksStore";
import { LooksPanel } from "../LooksPanel";
import { tint } from "../portraits";

vi.mock("@/hooks/queries/useVenueSettings", () => ({
    useVenueSettings: () => ({ data: defaultVenueForKit("hs") }),
}));
vi.mock("../../uniformPack/useFlatsWear", () => ({
    useFlatsWear: () => null,
}));
vi.mock("../portraits", async (original) => ({
    ...(await original<typeof import("../portraits")>()),
    usePortrait: () => undefined,
}));

const asked = vi.fn();
const chooseShowLooks = vi.fn();
const marcher = (id: number, section: string, prefix: string) => ({
    id,
    section,
    drill_prefix: prefix,
    drill_order: id,
    drill_number: `${prefix}${id}`,
});
const show = (
    people: Record<number, PersonPicks> = {},
    groupLooks: GroupLooks = {},
) => {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(marcherKeys.all(), [
        marcher(1, "Color Guard", "G"),
        marcher(2, "Color Guard", "G"),
        marcher(3, "Trumpet", "T"),
    ]);
    client.setQueryData(peopleKeys.all(), people);
    client.setQueryData(groupLooksKeys.all(), groupLooks);
    render(
        <TolgeeProvider tolgee={tolgee}>
            <QueryClientProvider client={client}>
                <LooksPanel onBack={() => undefined} />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
};
const select = (ids: number[]) =>
    useView3dSyncStore.getState().receiveSelection({
        selectedPageId: null,
        selectedMarcherIds: ids,
    });

beforeAll(async () => {
    await tolgee.run();
    window.view3d = {
        ...window.view3d,
        requestPeopleChange: asked,
        chooseShowLooks,
    } as typeof window.view3d;
});
beforeEach(() => {
    select([]);
    useLooksStore.getState().setOpen(true);
});
afterEach(() => {
    cleanup();
    asked.mockClear();
    useLooksStore.getState().setOpen(false);
});

describe("who is picked", () => {
    it("starts on the editor's selection and follows it", () => {
        useLooksStore.getState().setOpen(false);
        select([2]);
        useLooksStore.getState().setOpen(true);
        expect(useLooksStore.getState().picked).toEqual([2]);
        select([1, 3]);
        expect(useLooksStore.getState().picked).toEqual([1, 3]);
    });

    it("takes a click, adds with Shift, and takes a section", () => {
        show();
        fireEvent.click(screen.getByRole("button", { name: "G1" }));
        fireEvent.click(screen.getByRole("button", { name: "T3" }), {
            shiftKey: true,
        });
        expect(useLooksStore.getState().picked).toEqual([1, 3]);
        fireEvent.click(screen.getByRole("button", { name: "T3" }), {
            shiftKey: true,
        });
        expect(useLooksStore.getState().picked).toEqual([1]);
        fireEvent.click(screen.getByText("Color Guard"));
        expect(useLooksStore.getState().picked).toEqual([1, 2]);
    });
});

describe("what it asks for", () => {
    it("one change for everyone picked", () => {
        useLooksStore.getState().pick([1, 2]);
        show();
        fireEvent.click(screen.getByText("Athletic"));
        expect(asked).toHaveBeenCalledExactlyOnceWith([
            { marcherId: 1, patch: { build: "athletic" } },
            { marcherId: 2, patch: { build: "athletic" } },
        ]);
    });

    it("keeps an automatic value when it is clicked, and only then", () => {
        useLooksStore.getState().pick([1]);
        show();
        const current = () =>
            within(screen.getByTestId("view3d-looks-build")).getByRole(
                "radio",
                { checked: true },
            );
        const build = current().getAttribute("data-value");
        fireEvent.click(current());
        expect(asked).toHaveBeenCalledExactlyOnceWith([
            { marcherId: 1, patch: { build } },
        ]);
        cleanup();
        asked.mockClear();
        show({ 1: { build: "slim" } });
        fireEvent.click(current());
        expect(asked).not.toHaveBeenCalled();
    });

    it("goes back to automatic a part at a time, or whole", () => {
        useLooksStore.getState().pick([1]);
        show({ 1: { build: "slim", seed: 4 } });
        // only the part picked offers it
        fireEvent.click(screen.getByText("Use automatic"));
        expect(asked.mock.lastCall?.[0][0].patch).toEqual({ build: null });
        fireEvent.click(screen.getByText("Reset to automatic"));
        expect(asked.mock.lastCall?.[0][0].patch).toMatchObject({
            build: null,
            seed: null,
        });
    });

    it("shuffles with a roll each, leaving the picks alone", () => {
        useLooksStore.getState().pick([1, 2]);
        show({ 1: { build: "slim" } });
        fireEvent.click(screen.getByText("Shuffle"));
        const [a, b] = asked.mock.lastCall![0];
        expect(Object.keys(a.patch)).toEqual(["seed"]);
        expect(a.patch.seed).not.toBe(b.patch.seed);
    });

    it("shows the style their group's choice gives them", () => {
        useLooksStore.getState().pick([1]);
        show({}, { hair: { guard: "lowBun" } });
        expect(
            within(screen.getByTestId("view3d-looks-hairStyle")).getByRole(
                "combobox",
            ).textContent,
        ).toContain("Low bun");
    });

    it("offers no hair under a hat", () => {
        useLooksStore.getState().pick([3]);
        show();
        expect(screen.getByText("A hat covers their hair.")).toBeTruthy();
        expect(screen.queryByTestId("view3d-looks-hairStyle")).toBeNull();
    });
});

describe("copying from another show", () => {
    const other = {
        name: "Fall Show",
        performers: [
            { id: 51, drillNumber: "G1", picks: null },
            { id: 52, drillNumber: "G2", picks: '{"build":"full"}' },
        ],
    };
    const open = () =>
        fireEvent.click(screen.getByText("Copy looks from another show…"));

    it("shows what would change, and keeps looks set here unless told", async () => {
        chooseShowLooks.mockResolvedValue(other);
        show({ 2: { build: "slim" } });
        open();
        await screen.findByText("Copy looks from Fall Show");
        expect(screen.getByText("1 performer will change.")).toBeTruthy();
        expect(screen.getByText("Not in that show: T3")).toBeTruthy();
        expect(asked).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole("checkbox"));
        expect(screen.getByText("2 performers will change.")).toBeTruthy();
        fireEvent.click(screen.getByRole("checkbox"));
        fireEvent.click(screen.getByText("Copy looks"));
        expect(asked).toHaveBeenCalledOnce();
        expect(asked.mock.lastCall![0]).toMatchObject([
            { marcherId: 1, patch: { seed: 51, build: null } },
        ]);
        // back on the panel
        expect(screen.getByTestId("view3d-looks")).toBeTruthy();
    });

    it("changes nothing on Cancel, or when no file is chosen", async () => {
        chooseShowLooks.mockResolvedValueOnce(null);
        show();
        open();
        await Promise.resolve();
        expect(screen.getByTestId("view3d-looks")).toBeTruthy();
        chooseShowLooks.mockResolvedValue(other);
        open();
        fireEvent.click(await screen.findByText("Cancel"));
        expect(asked).not.toHaveBeenCalled();
    });

    it("says so when the file can't be read", async () => {
        chooseShowLooks.mockRejectedValue(new Error("not a database"));
        show();
        open();
        expect((await screen.findByRole("alert")).textContent).toContain(
            "Couldn't read that file",
        );
    });
});

it("a portrait takes the hair's, the skin's and the uniform's colors", () => {
    const px = new Uint8ClampedArray([
        204, 0, 0, 255, 0, 204, 0, 255, 9, 9, 9, 0,
    ]);
    tint(px, 0x643c25, 0xf1c9a5);
    expect([...px]).toEqual([100, 60, 37, 255, 241, 201, 165, 255, 9, 9, 9, 0]);
});
