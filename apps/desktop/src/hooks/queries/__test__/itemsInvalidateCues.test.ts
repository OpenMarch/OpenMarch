import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";

vi.mock("@/global/queryClient", () => ({ queryClient: undefined }));

const {
    applyPitPresetMutationOptions,
    createItemsMutationOptions,
    deleteItemsMutationOptions,
} = await import("../useItems");
const { cueKeys } = await import("../useCues");

/*
 * A prop's turn is a Facing cue (ADR 0015, 2026-12-05): making a turned prop writes one, and
 * deleting a prop takes it out of its cues (a cue left with nobody goes too). The cue query never
 * goes stale on its own, and a new marcher can take a deleted one's id, so a stale cue would turn
 * the next prop made. Each items mutation that adds or removes items refreshes the cues.
 */
describe("adding or removing items", () => {
    it.each([
        ["deleting", deleteItemsMutationOptions],
        ["creating", createItemsMutationOptions],
        ["applying a front ensemble preset", applyPitPresetMutationOptions],
    ])("refreshes the cue query when %s items", async (_, makeOptions) => {
        const qc = new QueryClient();
        const invalidate = vi
            .spyOn(qc, "invalidateQueries")
            .mockResolvedValue(undefined);
        const options = makeOptions(qc);

        await (options.onSuccess as (...args: unknown[]) => unknown)?.(
            undefined,
            undefined,
            undefined,
            undefined,
        );

        const keys = invalidate.mock.calls.map(
            ([filters]) => filters?.queryKey,
        );
        expect(keys).toContainEqual(cueKeys.all());
    });
});
