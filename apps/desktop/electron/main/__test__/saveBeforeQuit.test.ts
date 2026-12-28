// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import * as DatabaseServices from "@om-electron/database/database.services";
import {
    type UnpublishedChoice,
    createWorkingCopyHost,
} from "../workingCopyHost";
import { saveBeforeQuit, updatePreview } from "../saveBeforeQuit";
import { settlePendingDeletes } from "../../database/atomicFile";
import type { WorkingCopySession } from "../../database/workingCopy/WorkingCopySession";

/** Quitting with a real show open through a real working copy, wired as index.ts wires it. */
describe("saveBeforeQuit", () => {
    let root: string;
    let showPath: string;
    let thumbnails: Record<string, string>;
    let whenUnpublished: () => Promise<UnpublishedChoice | "retried">;
    let host: ReturnType<typeof createWorkingCopyHost>;

    const endWorkingCopy = (
        beforeRelease?: (session: WorkingCopySession) => Promise<void>,
    ) =>
        host.end("quit", () => DatabaseServices.closeDatabase(), beforeRelease);

    /** The renderer: it reads the field image from the database to draw the thumbnail. */
    const drawFromDatabase = async () => {
        const db = new DatabaseSync(DatabaseServices.getConnectionPath(), {
            readOnly: true,
        });
        try {
            const row = db.prepare("SELECT value FROM notes").get();
            return `<svg>${String(row?.value)}</svg>`;
        } finally {
            db.close();
        }
    };

    const quit = (requestPreview: () => Promise<string> = drawFromDatabase) =>
        saveBeforeQuit({
            endWorkingCopy,
            requestPreview,
            recordPreview: (path, svg) => (thumbnails[path] = svg),
        });

    const edit = (value = "edited") => {
        const db = new DatabaseSync(DatabaseServices.getConnectionPath());
        db.prepare("UPDATE notes SET value = ?").run(value);
        db.close();
        host.current!.noteActivity();
    };

    const savedValue = () => {
        const db = new DatabaseSync(showPath, { readOnly: true });
        try {
            return db.prepare("SELECT value FROM notes").get()?.value;
        } finally {
            db.close();
        }
    };

    beforeEach(async () => {
        vi.spyOn(console, "log").mockImplementation(() => {});
        vi.spyOn(console, "error").mockImplementation(() => {});
        root = fs.mkdtempSync(join(tmpdir(), "openmarch-quit-"));
        showPath = join(root, "Show.dots");
        const db = new DatabaseSync(showPath);
        db.exec("CREATE TABLE notes (value TEXT)");
        db.exec("INSERT INTO notes VALUES ('first')");
        db.close();
        thumbnails = { [showPath]: "<svg>old</svg>" };
        whenUnpublished = async () => "cancel";
        host = createWorkingCopyHost({
            sessionOptions: () => ({
                workingRoot: join(root, "working-copies"),
                debounceMs: 60_000,
                maxWaitMs: 60_000,
                pollMs: 60_000,
            }),
            askRecover: async () => "recover",
            askUnpublished: () => whenUnpublished(),
        });
        await host.open(showPath, {
            migrate: async () => ({ status: 200 }),
            connect: (session) =>
                DatabaseServices.connectToWorkingCopy({
                    showPath: session.showPath,
                    workingPath: session.workingPath,
                    onActivity: () => session.noteActivity(),
                }),
        });
    });

    afterEach(async () => {
        await host.discardCurrent(() => DatabaseServices.closeDatabase());
        fs.rmSync(root, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    it("saves the show and updates its Recent Files thumbnail", async () => {
        edit();

        expect(await quit()).toBe(true);

        expect(savedValue()).toBe("edited");
        expect(host.current).toBeNull();
        expect(thumbnails).toEqual({ [showPath]: "<svg>edited</svg>" });
    });

    it.each([
        ["doesn't answer", () => Promise.reject(new Error("Timeout"))],
        ["can't draw the show", async () => "ERROR: Failed to generate SVG"],
    ])(
        "still saves, and keeps the old thumbnail, when the window %s",
        async (_, requestPreview) => {
            edit();

            expect(await quit(requestPreview)).toBe(true);

            expect(savedValue()).toBe("edited");
            expect(thumbnails).toEqual({ [showPath]: "<svg>old</svg>" });
        },
    );

    it("saves before it asks for the thumbnail, and doesn't wait long for a window that hangs", async () => {
        edit();
        let savedWhenAsked: unknown;

        const started = performance.now();
        expect(
            await quit(() => {
                savedWhenAsked = savedValue();
                return new Promise(() => undefined);
            }),
        ).toBe(true);

        expect(savedWhenAsked).toBe("edited");
        expect(performance.now() - started).toBeLessThan(3000);
        expect(host.current).toBeNull();
        expect(thumbnails).toEqual({ [showPath]: "<svg>old</svg>" });
    }, 10_000);

    it("saves edits made while the thumbnail is drawn", async () => {
        edit();

        expect(
            await quit(async () => {
                edit("typed while drawing");
                return drawFromDatabase();
            }),
        ).toBe(true);

        expect(savedValue()).toBe("typed while drawing");
        expect(host.listRecoverable()).toEqual([]);
    });

    it("asks once about a save that fails, and keeps the changes when the person closes anyway", async () => {
        edit();
        fs.rmSync(showPath);
        let asked = 0;
        whenUnpublished = async () => {
            asked++;
            return "close";
        };

        expect(await quit()).toBe(true);

        expect(asked).toBe(1);
        expect(host.current).toBeNull();
        expect(host.listRecoverable()).toHaveLength(1);
    });

    it("asks about edits made while the thumbnail is drawn when they can't be saved", async () => {
        edit();
        let asked = 0;
        whenUnpublished = async () => {
            asked++;
            return "cancel";
        };

        expect(
            await quit(async () => {
                edit("typed while drawing");
                fs.rmSync(showPath);
                return "<svg>new</svg>";
            }),
        ).toBe(false);

        expect(asked).toBe(1);
        expect(host.current).not.toBeNull();
    });

    it("doesn't wait for temp files a sync app holds", async () => {
        const held = ["0badf00d", "1badf00d", "2badf00d"].map(
            (hex) => `.~Show.dots.${hex}.tmp`,
        );
        for (const name of held) fs.writeFileSync(join(root, name), "x");
        let uploading = true;
        const unlink = fs.promises.unlink;
        vi.spyOn(fs.promises, "unlink").mockImplementation(async (file) => {
            if (uploading && held.includes(basename(String(file))))
                throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
            await unlink(file);
        });
        edit();

        const started = performance.now();
        expect(await quit()).toBe(true);

        // One second for each held file before
        expect(performance.now() - started).toBeLessThan(1500);
        expect(savedValue()).toBe("edited");
        uploading = false;
        expect(await settlePendingDeletes()).toEqual({ settled: true });
        expect(fs.readdirSync(root).sort()).toEqual([
            "Show.dots",
            "working-copies",
        ]);
    }, 20_000);

    it("gives the thumbnail to the new file when the person saves the show elsewhere", async () => {
        const copyPath = join(root, "Copy.dots");
        edit();
        fs.rmSync(showPath);
        whenUnpublished = async () => {
            await host.current!.retarget(copyPath);
            return "retried";
        };

        expect(await quit()).toBe(true);

        expect(thumbnails[copyPath]).toBe("<svg>edited</svg>");
        expect(thumbnails[showPath]).toBe("<svg>old</svg>");
    });

    describe("as another show opens", () => {
        /** What setActiveDb does with the show being left (index.ts). */
        const openOther = (
            requestPreview: () => Promise<string> = drawFromDatabase,
            recordPreview = (path: string, svg: string) => {
                thumbnails[path] = svg;
            },
        ) =>
            host.prepareOpen(otherPath, {
                closeConnections: () => DatabaseServices.closeDatabase(),
                beforeRelease: (session) =>
                    updatePreview(session, { requestPreview, recordPreview }),
            });
        let otherPath: string;

        beforeEach(() => {
            otherPath = join(root, "Other.dots");
            fs.copyFileSync(showPath, otherPath);
            thumbnails[otherPath] = "<svg>other</svg>";
        });
        afterEach(() => DatabaseServices.forceResumeSqlProxy());

        it("updates the thumbnail of the show being left, not of the one opening", async () => {
            edit();

            expect(await openOther()).toBeNull();

            expect(host.current).toBeNull();
            expect(thumbnails).toEqual({
                [showPath]: "<svg>edited</svg>",
                [otherPath]: "<svg>other</svg>",
            });
        });

        it.each<[string, () => Promise<string>]>([
            ["fails", () => Promise.reject(new Error("Timeout"))],
            ["is empty", async () => ""],
            ["is an error", async () => "ERROR: Failed to generate SVG"],
            ["never comes", () => new Promise(() => undefined)],
        ])(
            "opens it, saves the typing and keeps the old thumbnail when the drawing %s",
            async (_, answer) => {
                edit();

                const started = performance.now();
                expect(
                    await openOther(() => {
                        edit("typed last");
                        return answer();
                    }),
                ).toBeNull();

                expect(performance.now() - started).toBeLessThan(3000);
                expect(host.current).toBeNull();
                expect(savedValue()).toBe("typed last");
                expect(thumbnails[showPath]).toBe("<svg>old</svg>");
            },
            10_000,
        );

        it("opens it and saves the typing when the thumbnail can't be stored", async () => {
            expect(
                await openOther(
                    async () => {
                        edit("typed last");
                        return "<svg>new</svg>";
                    },
                    () => {
                        throw new Error("ENOSPC");
                    },
                ),
            ).toBeNull();

            expect(host.current).toBeNull();
            expect(savedValue()).toBe("typed last");
        });

        it("doesn't take the drawing of a page that still shows an earlier show", async () => {
            // This show just opened, and the window hasn't reloaded with it yet
            DatabaseServices.suspendSqlProxy("a file is being opened");
            const requestPreview = vi.fn(async () => "<svg>earlier</svg>");

            expect(await openOther(requestPreview)).toBeNull();

            expect(requestPreview).not.toHaveBeenCalled();
            expect(thumbnails[showPath]).toBe("<svg>old</svg>");
        });
    });

    it("leaves the show open when the person cancels", async () => {
        edit();
        fs.rmSync(showPath);

        expect(await quit()).toBe(false);

        expect(host.current).not.toBeNull();
        expect(DatabaseServices.getDbPath()).toBe(showPath);
    });
});
