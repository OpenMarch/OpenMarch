import { beforeEach, describe, expect, it, vi } from "vitest";
import { createNewShowRequest } from "../newShowRequest";

describe("a new show asked for with another open", () => {
    let settings: Map<string, unknown>;
    const set = vi.fn((key: string, value: unknown) => {
        settings.set(key, value);
    });
    const make = () =>
        createNewShowRequest({ get: (key) => settings.get(key), set });
    beforeEach(() => {
        settings = new Map();
        set.mockClear();
    });

    it("waits for the start page once the open show has closed", () => {
        make().showClosed(true);
        // Over the reload, and a restart
        expect(make().pending()).toBe(true);
    });

    it("ends when the dialog opens or another show opens instead", () => {
        const request = make();
        request.showClosed(true);
        request.forget();
        expect(request.pending()).toBe(false);
    });

    it("isn't left for a later close, even by an earlier version", () => {
        settings.set("pendingNewShowDialog", true);
        const request = make();
        request.showClosed(false);
        expect(request.pending()).toBe(false);
    });

    it("writes the settings only when it changes", () => {
        const request = make();
        request.forget();
        request.showClosed(false);
        expect(set).not.toHaveBeenCalled();
    });
});
