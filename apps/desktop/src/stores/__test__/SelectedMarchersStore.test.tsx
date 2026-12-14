import { act, render, waitFor } from "@testing-library/react";
import { expect } from "vitest";
import { describeDbTests } from "@/test/base";
import type Marcher from "@/global/classes/Marcher";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    getSelectedMarchers,
    setSelectedMarchers,
} from "@/stores/SelectedMarchersStore";

// The selection lives in a store, so code outside React can read and set it (fork #376); the
// provider keeps it in step with the open show.

let seen: number[] = [];
function SelectionProbe() {
    seen = useSelectedMarchers().selectedMarchers.map((m) => m.id);
    return null;
}

const marcher = (id: number) => ({ id }) as Marcher;

describeDbTests("SelectedMarchersStore", (it) => {
    it("a selection set outside React shows in components, and one set in React reads outside it", async ({
        wrapper: Wrapper,
        db,
        marchersAndPages,
    }) => {
        // The db fixture sets up window.electron's SQL proxy
        expect(db).toBeDefined();
        const [first, second] = marchersAndPages.expectedMarchers;
        await act(async () => setSelectedMarchers([marcher(first!.id)]));
        const { unmount } = render(
            <Wrapper>
                <SelectionProbe />
            </Wrapper>,
        );
        await waitFor(() => expect(seen).toEqual([first!.id]));

        await act(async () => setSelectedMarchers([marcher(second!.id)]));
        expect(getSelectedMarchers().map((m) => m.id)).toEqual([second!.id]);
        await waitFor(() => expect(seen).toEqual([second!.id]));

        // Closing the show (the provider unmounts) clears the selection
        unmount();
        expect(getSelectedMarchers()).toEqual([]);
    });

    it("drops a marcher that isn't in the show once the marchers load", async ({
        wrapper: Wrapper,
        db,
        marchersAndPages,
    }) => {
        // The db fixture sets up window.electron's SQL proxy
        expect(db).toBeDefined();
        const [first] = marchersAndPages.expectedMarchers;
        await act(async () =>
            setSelectedMarchers([marcher(first!.id), marcher(99999)]),
        );
        const { unmount } = render(
            <Wrapper>
                <SelectionProbe />
            </Wrapper>,
        );
        await waitFor(() =>
            expect(getSelectedMarchers().map((m) => m.id)).toEqual([first!.id]),
        );
        unmount();
    });
});
