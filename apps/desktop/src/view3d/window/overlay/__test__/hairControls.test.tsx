/** The Performers tab's hair pickers and the looks new shows start with, over a stand-in venue. */
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import tolgee from "@/global/singletons/Tolgee";
import {
    defaultVenueForKit,
    type VenueSettings,
} from "@/view3d/core/venueSettings";
import { loadLookDefaults, saveLookDefaults } from "../../lookDefaults";
import type { GroupLooks } from "@/view3d/core/marchers/groupLooks";
import { HairPicker, useHairGroups } from "../HairControls";
import { LookDefaults } from "../LookDefaults";

const venue = { current: defaultVenueForKit("hs") as VenueSettings };
const looks = { current: {} as GroupLooks };
const flats = { current: null as null | { hat: boolean } };

vi.mock("@/hooks/queries/useVenueSettings", () => ({
    useVenueSettings: () => ({ data: venue.current }),
}));
vi.mock("@/db-functions/view3dLooks", () => ({
    getGroupLooks: () => Promise.resolve(looks.current),
}));
vi.mock("../../uniformPack/useFlatsWear", () => ({
    useFlatsWear: () =>
        flats.current && { key: "sample", look: { options: flats.current } },
}));

const asked = vi.fn();
let client = new QueryClient();
const wrapper = ({ children }: { children: ReactNode }) => (
    <TolgeeProvider tolgee={tolgee}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </TolgeeProvider>
);
const Groups = () => <p data-testid="groups">{useHairGroups().join()}</p>;

beforeAll(async () => {
    await tolgee.run();
    window.view3d = {
        ...window.view3d,
        requestLooksChange: asked,
    } as typeof window.view3d;
});
afterEach(() => {
    cleanup();
    asked.mockClear();
    saveLookDefaults(null);
    venue.current = defaultVenueForKit("hs");
    looks.current = {};
    client = new QueryClient();
    flats.current = null;
});

describe("the hair pickers", () => {
    it("asks for only the group picked, and starts one style on a low bun", async () => {
        looks.current = { hair: { frontEnsemble: "up" } };
        render(<HairPicker group="guard" />, { wrapper });
        fireEvent.click(await screen.findByText("Varied"));
        expect(asked).not.toHaveBeenCalled();
        fireEvent.click(screen.getByText("Down"));
        expect(asked.mock.lastCall).toEqual([{ hair: { guard: "down" } }]);
        fireEvent.click(screen.getByText("One style"));
        expect(asked.mock.lastCall).toEqual([{ hair: { guard: "lowBun" } }]);
    });

    it("lists the styles only while one style is on", async () => {
        render(<HairPicker group="guard" />, { wrapper });
        await screen.findByText("Varied");
        expect(screen.queryByRole("combobox")).toBeNull();
        looks.current = { hair: { guard: "locsDown" } };
        await client.invalidateQueries();
        expect((await screen.findByRole("combobox")).textContent).toBe(
            "Locs, down",
        );
    });

    it("offers the band's hair only while its uniform has no hat", () => {
        for (const [hat, groups] of [
            [true, "guard,frontEnsemble"],
            [false, "guard,frontEnsemble,band"],
        ] as const) {
            flats.current = { hat };
            render(<Groups />, { wrapper });
            expect(screen.getByTestId("groups").textContent).toBe(groups);
            cleanup();
        }
    });
});

describe("looks for new shows", () => {
    it("saves this show's, says so, and stops", async () => {
        venue.current = {
            ...venue.current,
            tuba: "sousaphone",
            crowd: false,
        };
        looks.current = { hair: { guard: "up" } };
        const { rerender } = render(<LookDefaults />, { wrapper });
        const use = await screen.findByTestId("view3d-look-defaults-use");
        expect(screen.queryByTestId("view3d-look-defaults-stop")).toBeNull();
        fireEvent.click(use);
        // the looks, not the venue
        expect(loadLookDefaults()).toEqual({
            tuba: "sousaphone",
            hair: { guard: "up" },
        });
        expect(screen.queryByTestId("view3d-look-defaults-use")).toBeNull();
        // another look here: the saved one stays until replaced
        venue.current = { ...venue.current, tuba: "contra" };
        rerender(<LookDefaults />);
        expect(screen.getByRole("status").textContent).toContain("other looks");
        expect(screen.getByTestId("view3d-look-defaults-use")).toBeTruthy();
        fireEvent.click(screen.getByTestId("view3d-look-defaults-stop"));
        expect(loadLookDefaults()).toBeNull();
    });

    it("keeps what it can read of saved looks", () => {
        localStorage.setItem(
            "view3d.lookDefaults",
            JSON.stringify({ uniforms: "from 2030", tuba: "sousaphone" }),
        );
        expect(loadLookDefaults()?.tuba).toBe("sousaphone");
        expect(loadLookDefaults()?.uniforms).toBeUndefined();
        localStorage.setItem("view3d.lookDefaults", "{");
        expect(loadLookDefaults()).toBeNull();
    });
});
