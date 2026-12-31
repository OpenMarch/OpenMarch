// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
    addRecentFile,
    clearRecentFiles,
    getRecentFiles,
    updateRecentFileSvgPreview,
} from "../recent-files-service";

vi.mock("electron-store", () => ({
    default: class {
        private data: Record<string, unknown> = {};
        get(key: string, fallback: unknown) {
            return structuredClone(this.data[key] ?? fallback);
        }
        set(key: string, value: unknown) {
            this.data[key] = structuredClone(value);
        }
    },
}));

const files = () => getRecentFiles().map((f) => [f.path, f.svgPreview]);

describe("Recent Files thumbnails", () => {
    beforeEach(() => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        clearRecentFiles();
        addRecentFile("/shows/A.dots");
        addRecentFile("/shows/B.dots");
        updateRecentFileSvgPreview("/shows/A.dots", "<svg>A</svg>");
    });

    it("keeps a show's thumbnail when the show is opened again", () => {
        addRecentFile("/shows/A.dots", { keepPreview: true });
        expect(files()).toEqual([
            ["/shows/A.dots", "<svg>A</svg>"],
            ["/shows/B.dots", undefined],
        ]);
    });

    it("drops the thumbnail of a show that another file replaced", () => {
        addRecentFile("/shows/A.dots");
        expect(files()[0]).toEqual(["/shows/A.dots", undefined]);
    });

    it("doesn't replace a thumbnail with an empty one", () => {
        expect(updateRecentFileSvgPreview("/shows/A.dots", "")).toBe(false);
        expect(files()[1]).toEqual(["/shows/A.dots", "<svg>A</svg>"]);
    });
});
