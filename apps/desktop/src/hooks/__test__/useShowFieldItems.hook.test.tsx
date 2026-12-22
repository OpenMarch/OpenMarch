import { describe, expect, it } from "vitest";
import React from "react";
import { act, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
    allItemsQueryOptions,
    itemGeometryQueryOptions,
} from "@/hooks/queries";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import { showAssetsQueryOptions } from "@/hooks/queries/useShowAssets";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useShowFieldItems } from "../useShowFieldItems";

const ROWS = [
    {
        id: 1,
        marcher_id: 10,
        kind: "prop",
        color: null,
        locked: 0,
        model: null,
        marcher: { name: "Riser", drill_prefix: "P", drill_order: 1 },
    },
];
const BEATS = [{ id: 0, index: 0, duration: 0 }];

function wrapper() {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(allItemsQueryOptions().queryKey, ROWS as never);
    client.setQueryData(itemGeometryQueryOptions().queryKey, []);
    client.setQueryData(allCuesQueryOptions().queryKey, []);
    client.setQueryData(showAssetsQueryOptions().queryKey, []);
    return ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
}

describe("useShowFieldItems", () => {
    it("keeps what the field draws when only the prop names are shown or hidden", () => {
        const setNames = (showPropNames: boolean) => {
            const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
            setUiSettings({ ...uiSettings, showPropNames });
        };
        setNames(false);
        const { result } = renderHook(() => useShowFieldItems(BEATS), {
            wrapper: wrapper(),
        });
        expect(result.current.isLoading).toBe(false);
        const { data } = result.current;
        expect(result.current.labels.get(10)).toBe("");

        act(() => setNames(true));
        expect(result.current.labels.get(10)).toBe("Riser");
        expect(result.current.data).toBe(data);
    });
});
