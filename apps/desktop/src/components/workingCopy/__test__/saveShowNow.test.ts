// @vitest-environment node
import { describe, expect, it } from "vitest";
import type {
    WorkingCopyState,
    WorkingCopyStatus,
} from "@om-electron/database/workingCopy/WorkingCopySession";
import { saveShowNow, type SaveNowHost } from "../saveShowNow";

/** A host whose open show is in `state` (null: edited in place), counting the writes asked for */
function hostWith(state: WorkingCopyState | null, ready = true) {
    const writes = { count: 0 };
    const status: WorkingCopyStatus | null = state && {
        state,
        showPath: "/shows/fall.dots",
        lastSavedAt: null,
    };
    const host: SaveNowHost = {
        databaseIsReady: async () => ready,
        workingCopy: {
            getStatus: async () => status,
            saveNow: async () => {
                writes.count++;
            },
        },
    };
    return { host, writes };
}

describe("saveShowNow (fork #1491)", () => {
    it.each(["unsaved", "saving", "deferred", "readOnly", "conflict"] as const)(
        "writes the show when its file is behind (%s)",
        async (state) => {
            const { host, writes } = hostWith(state);
            expect(await saveShowNow(host)).toBe("saving");
            expect(writes.count).toBe(1);
        },
    );

    it("writes nothing when the file already holds every change", async () => {
        const { host, writes } = hostWith("saved");
        expect(await saveShowNow(host)).toBe("alreadySaved");
        expect(writes.count).toBe(0);
    });

    it("counts a show edited in place as saved", async () => {
        const { host, writes } = hostWith(null);
        expect(await saveShowNow(host)).toBe("alreadySaved");
        expect(writes.count).toBe(0);
    });

    it("counts a show as saved on a host with no working copies", async () => {
        expect(await saveShowNow({ databaseIsReady: async () => true })).toBe(
            "alreadySaved",
        );
        const noHandler: SaveNowHost = {
            databaseIsReady: async () => true,
            workingCopy: {
                getStatus: () => Promise.reject(new Error("No handler")),
                saveNow: () => Promise.reject(new Error("No handler")),
            },
        };
        expect(await saveShowNow(noHandler)).toBe("alreadySaved");
    });

    it("has nothing to say with no show open", async () => {
        const { host, writes } = hostWith("unsaved", false);
        expect(await saveShowNow(host)).toBe("noShow");
        expect(await saveShowNow(hostWith("closed").host)).toBe("noShow");
        expect(writes.count).toBe(0);
    });
});
