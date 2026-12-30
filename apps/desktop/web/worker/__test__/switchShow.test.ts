// @vitest-environment node
/**
 * The worker itself (`../index.ts`) on sqlite-wasm, sent the messages a page sends it: a page that is
 * about to reload into another show mustn't change that show.
 */
import {
    afterAll,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import {
    WEB_CHANNELS,
    WORKER_ERRORS,
    type FromWorker,
    type ToWorker,
} from "../../protocol";

vi.mock("electron", () => import("../electron"));
// Drizzle is loaded as it is, with the real `fs`, so the migrations come from the real folder. The
// shows are only in the worker's memory
vi.mock("../fs", async (actual) => ({
    ...(await actual<typeof import("../fs")>()),
    MIGRATIONS_FOLDER: (await import("path")).resolve(
        __dirname,
        "../../../electron/database/migrations",
    ),
}));
vi.mock("../sqlite", async (actual) => {
    const real = await actual<typeof import("../sqlite")>();
    return { ...real, renameDatabase: vi.fn(real.renameDatabase) };
});
vi.mock("fs", async (actual) => {
    const real = await actual<typeof import("fs")>();
    const web = await vi.importActual<typeof import("../fs")>("../fs");
    const { databaseExists } = await import("../sqlite");
    const mixed = {
        ...real,
        existsSync: (path: string) =>
            databaseExists(path) || real.existsSync(path),
        accessSync: web.accessSync,
        openSync: web.openSync,
    };
    return { ...mixed, default: mixed };
});

type Listener = (event: { data: ToWorker }) => void;

const { getBuiltinModule } = process;
let send: Listener;
let nextId = 1;
const waiting = new Map<number, (message: FromWorker) => void>();

function invoke<T = unknown>(channel: string, ...args: unknown[]): Promise<T> {
    const id = nextId++;
    return new Promise<T>((resolve, reject) => {
        waiting.set(id, (message) => {
            if (message.type !== "result") return;
            if (message.ok) resolve(message.value as T);
            else reject(new Error(message.error));
        });
        send({ data: { type: "invoke", id, channel, args } });
    });
}

const sql = (statement: string, method = "run") =>
    invoke<{ rows: unknown[] }>("sql:proxy", statement, [], method);

/** `column` of `table` in the show that is open, read from the file it would be saved as */
async function openShowNames(table: string, column: string): Promise<string[]> {
    const show = await invoke<{ bytes: Uint8Array }>(WEB_CHANNELS.exportShow);
    const { DatabaseSync, deleteDatabase, writeDatabase } =
        await import("../sqlite");
    writeDatabase("/check.dots", show.bytes);
    const rows = new DatabaseSync("/check.dots")
        .prepare(`SELECT ${column} AS name FROM ${table} ORDER BY name`)
        .all() as { name: string }[];
    deleteDatabase("/check.dots");
    return rows.map(({ name }) => name);
}

const marchersInOpenShow = () => openShowNames("marchers", "name");

const addMarcher = (name: string, order: number) =>
    `INSERT INTO marchers (name, section, drill_prefix, drill_order)
     VALUES ('${name}', 'Brass', 'B', ${order})`;

let first: Uint8Array;
let second: Uint8Array;

/** A new show's file with one marcher in it */
async function makeShow(name: string): Promise<Uint8Array> {
    await invoke("newShow:createDraft");
    await sql(addMarcher(name, 1));
    expect(await invoke("newShow:finalizeDraft", "", name)).toBe(200);
    const show = await invoke<{ bytes: Uint8Array }>(WEB_CHANNELS.exportShow);
    return show.bytes;
}

beforeAll(async () => {
    const ready = new Promise<void>((resolve, reject) => {
        vi.stubGlobal("postMessage", (message: FromWorker) => {
            if (message.type === "ready") resolve();
            if (message.type === "fatal") reject(new Error(message.message));
            if (message.type === "result") {
                waiting.get(message.id)?.(message);
                waiting.delete(message.id);
            }
        });
    });
    vi.stubGlobal("addEventListener", (_: string, listener: Listener) => {
        send = listener;
    });
    await import("../index");
    await ready;
    first = await makeShow("First");
    second = await makeShow("Second");
});

afterAll(() => {
    process.getBuiltinModule = getBuiltinModule;
    vi.unstubAllGlobals();
});

const openForThisPage = (bytes: Uint8Array, name: string) =>
    invoke(WEB_CHANNELS.openShow, bytes, name, false, true, true);

describe("a page whose show was replaced", () => {
    beforeEach(async () => {
        expect(await openForThisPage(first, "First")).toBe(200);
    });

    it("can edit a show opened as the page starts", async () => {
        await sql(addMarcher("Added", 2));
        expect(await marchersInOpenShow()).toEqual(["Added", "First"]);
    });

    it.each<[string, () => Promise<unknown>]>([
        ["a statement", () => sql(addMarcher("Late", 2))],
        [
            "an edit sent as a batch",
            () =>
                Promise.all([
                    sql("BEGIN"),
                    invoke("sql:exec-batch", [
                        {
                            sql: addMarcher("Late", 2),
                            method: "run",
                            paramSets: [[]],
                        },
                    ]),
                    sql("COMMIT"),
                ]),
        ],
        ["raw SQL", () => invoke("unsafeSql:proxy", addMarcher("Late", 2))],
    ])("can't put %s in the show just opened", async (_, change) => {
        const opened = invoke(WEB_CHANNELS.openShow, second, "Second");
        const late = change();
        await expect(late).rejects.toThrow("another show was opened");
        expect(await opened).toBe(200);
        expect(await marchersInOpenShow()).toEqual(["Second"]);
    });

    it("can't put music in the show just opened, and says why", async () => {
        const opened = invoke(WEB_CHANNELS.openShow, second, "Second");
        const late = invoke(
            WEB_CHANNELS.insertAudio,
            new ArrayBuffer(1),
            "a.mp3",
        );
        expect(await late).toMatchObject({
            success: false,
            error: { message: WORKER_ERRORS.musicForOtherShow.messageKey },
        });
        expect(await opened).toBe(200);
        expect(await openShowNames("audio_files", "nickname")).toEqual([]);
    });

    it("can't put the rest of an edit in the show just opened", async () => {
        await sql("BEGIN");
        await sql(addMarcher("Early", 2));
        const opened = invoke(WEB_CHANNELS.openShow, second, "Second");
        const rest = [sql(addMarcher("Late", 3)), sql("COMMIT")];
        for (const { status } of await Promise.allSettled(rest))
            expect(status).toBe("rejected");
        expect(await opened).toBe(200);
        expect(await marchersInOpenShow()).toEqual(["Second"]);
    });

    it("can't change anything once its show is closed", async () => {
        const closed = invoke(WEB_CHANNELS.closeShow);
        const late = sql(addMarcher("Late", 2));
        await expect(late).rejects.toThrow();
        await closed;
        expect(await invoke(WEB_CHANNELS.exportShow)).toBeNull();
    });

    it("goes on editing its show when the file can't be opened", async () => {
        expect(
            await invoke(WEB_CHANNELS.openShow, new Uint8Array(100), "Bad"),
        ).toBe(415);
        await sql(addMarcher("Added", 2));
        expect(await marchersInOpenShow()).toEqual(["Added", "First"]);
    });

    it.each([
        ["goes on editing its show", "Second", ["Added", "First"]],
        // Its place was already taken: with no show open, nothing can replace its stored copy
        ["can't edit a half-replaced show", "First", null],
    ])(
        "%s when the new one can't be put in place",
        async (_, name, marchers) => {
            const { deleteDatabase, renameDatabase, writeDatabase } =
                await import("../sqlite");
            vi.mocked(renameDatabase).mockImplementationOnce((_from, to) => {
                deleteDatabase(to);
                writeDatabase(to, new Uint8Array());
                throw new Error("out of memory");
            });
            expect(await invoke(WEB_CHANNELS.openShow, second, name)).toBe(500);
            const edit = sql(addMarcher("Added", 2));
            if (marchers) {
                await edit;
                expect(await marchersInOpenShow()).toEqual(marchers);
            } else {
                await expect(edit).rejects.toThrow();
                expect(await invoke(WEB_CHANNELS.exportShow)).toBeNull();
            }
        },
    );

    it("can make a new show when it couldn't reload into the one it opened", async () => {
        await invoke(WEB_CHANNELS.openShow, second, "Second");
        await invoke("newShow:createDraft");
        await sql(addMarcher("Draft", 1));
        expect(await marchersInOpenShow()).toEqual(["Draft"]);
    });
});
