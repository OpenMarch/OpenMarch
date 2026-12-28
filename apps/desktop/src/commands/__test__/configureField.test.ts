/* eslint-disable max-lines-per-function */
import { afterEach, expect } from "vitest";
import { describeDbTests, type DbConnection } from "@/test/base";
import {
    applyFieldEdits,
    getFieldPropertiesInTransaction,
} from "@/db-functions/fieldEdits";
import { getCurrentUndoGroup, performUndo } from "@/db-functions/history";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import { runAgentCall } from "@/agents/runAgentCall";
import { useFieldEditModeStore } from "@/field/editMode/fieldEditModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { configureFieldCommand } from "../configureField";
import { runCommand } from "../runCommand";
import { isValidResult } from "../result";

/**
 * Configure the field run headless, as an agent would call it (fork #1503): explicit parameters,
 * a result, no React.
 */

const configure = (db: DbConnection, params: unknown, dryRun = false) =>
    runCommand(configureFieldCommand, params, {
        surface: "agent",
        db,
        dryRun,
    });

const fieldJson = async (db: DbConnection) =>
    JSON.stringify(await getFieldPropertiesInTransaction({ tx: db }));

const COLLEGE = "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES";
const collegeName = FieldPropertiesTemplates[COLLEGE].name;

afterEach(() => {
    useFieldEditModeStore.setState({ active: false });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
    showClosed();
});

let callSeq = 0;
const call = (tool: string, args: unknown) => ({
    callId: `cf_${++callSeq}`,
    tool,
    args,
    client: "Test Agent",
});

/** The field's lines as get_show_summary gives them */
type SummaryLines = Record<
    "x" | "y",
    { steps: number; name: string; visible: boolean }[]
>;

describeDbTests("configureField command", (it) => {
    it("bases the field on a template as one undo step, and again changes nothing", async ({
        db,
    }) => {
        const before = await fieldJson(db);
        const group = await getCurrentUndoGroup(db);

        const outcome = await configure(db, {
            template: COLLEGE,
            keep: "none",
        });
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: `The field now uses the ${collegeName} template.`,
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.committed).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        const field = await getFieldPropertiesInTransaction({ tx: db });
        expect(field.name).toBe(collegeName);

        // Idempotent: the same call again writes nothing and makes no step
        const again = await configure(db, { template: COLLEGE, keep: "none" });
        expect(again.result).toMatchObject({
            ok: true,
            summary: "Nothing changed: it was already that way.",
        });
        expect(again.committed).toBe(false);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);

        await performUndo(db);
        expect(await fieldJson(db)).toBe(before);
    });

    it("a reset keeps the field's own name, and one undo brings the renamed, edited field back (#1714)", async ({
        db,
    }) => {
        await configure(db, { template: COLLEGE, keep: "none" });
        const renamed = await configure(db, {
            settings: { name: "Lincoln High field", half_line_x_interval: 3 },
        });
        expect(renamed.committed).toBe(true);
        const before = await fieldJson(db);
        const group = await getCurrentUndoGroup(db);

        const reset = await configure(db, { template: COLLEGE, keep: "none" });
        expect(reset.committed).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        const field = await getFieldPropertiesInTransaction({ tx: db });
        expect(field.name).toBe("Lincoln High field");
        expect(field.templateId).toBe(COLLEGE);
        expect(field.halfLineXInterval).toBe(
            FieldPropertiesTemplates[COLLEGE].halfLineXInterval,
        );

        await performUndo(db);
        expect(await fieldJson(db)).toBe(before);
    });

    it("a dry run says what it would do and writes nothing", async ({ db }) => {
        const before = await fieldJson(db);
        const group = await getCurrentUndoGroup(db);
        const outcome = await configure(db, { template: COLLEGE }, true);
        expect(outcome.result).toMatchObject({
            ok: true,
            dryRun: true,
            summary: `The field would use the ${collegeName} template.`,
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(outcome.committed).toBe(false);
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(await fieldJson(db)).toBe(before);
    });

    it("refuses bad parameters, naming them, and writes nothing", async ({
        db,
    }) => {
        const before = await fieldJson(db);
        for (const [params, param] of [
            [{ template: "MOON_FIELD" }, "template"],
            [{}, "template"],
            [{ template: COLLEGE, keep: "colors" }, "keep"],
            [{ template: COLLEGE, size: 3 }, "size"],
        ] as const) {
            const { result } = await configure(db, params);
            expect(result).toMatchObject({
                ok: false,
                code: "invalid_params",
                param,
            });
            expect(isValidResult(result)).toBe(true);
        }
        expect(await fieldJson(db)).toBe(before);
    });

    it("changes the field's settings and lines as one undo step, as the Field panel's edits do", async ({
        db,
    }) => {
        await configure(db, { template: COLLEGE, keep: "none" });
        const before = await fieldJson(db);
        const group = await getCurrentUndoGroup(db);
        const field = await getFieldPropertiesInTransaction({ tx: db });
        // The back sideline, as agents place y lines: steps from the front toward the back
        const back = Math.min(
            ...field.yCheckpoints.map((c) => c.stepsFromCenterFront),
        );
        const params = {
            settings: { step_size_inches: 30, use_hashes: false },
            lines: [
                {
                    op: "remove",
                    lines: [{ axis: "x", steps: 80 }],
                    mirror: true,
                },
                {
                    op: "update",
                    lines: [{ axis: "y", steps: -back }],
                    name: "Back line",
                },
            ],
        };
        const outcome = await configure(db, params);
        expect(outcome.result).toMatchObject({
            ok: true,
            summary: "Changed the field, and its size.",
            warnings: expect.arrayContaining([
                expect.objectContaining({ code: "field_resized" }),
            ]),
        });
        expect(isValidResult(outcome.result)).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        const byCommand = await fieldJson(db);
        const after = await getFieldPropertiesInTransaction({ tx: db });
        expect(after.stepSizeInches).toBe(30);
        expect(after.useHashes).toBe(false);
        expect(
            after.xCheckpoints.some(
                (c) => Math.abs(Math.abs(c.stepsFromCenterFront) - 80) < 0.01,
            ),
        ).toBe(false);
        expect(
            after.yCheckpoints.find((c) => c.stepsFromCenterFront === back)!
                .name,
        ).toBe("Back line");

        // Again: nothing changes, so no step
        const again = await configure(db, {
            settings: params.settings,
        });
        expect(again.committed).toBe(false);

        await performUndo(db);
        expect(await fieldJson(db)).toBe(before);

        // The person's path: the panel's field edits, by line id
        const id = (axis: "x" | "y", steps: number) =>
            (axis === "x" ? field.xCheckpoints : field.yCheckpoints).find(
                (c) => Math.abs(c.stepsFromCenterFront - steps) < 0.01,
            )!.id;
        await applyFieldEdits({
            db,
            edits: [
                {
                    edit: "setFieldSettings",
                    args: { patch: { stepSizeInches: 30, useHashes: false } },
                },
                {
                    edit: "removeCheckpoints",
                    args: {
                        ids: [{ axis: "x", id: id("x", 80) }],
                        mirror: true,
                    },
                },
                {
                    edit: "updateCheckpoints",
                    args: {
                        ids: [{ axis: "y", id: id("y", back) }],
                        patch: { name: "Back line" },
                    },
                },
            ],
        });
        expect(await fieldJson(db)).toBe(byCommand);
    });

    it("refuses a line that isn't there, saying where the lines are, and writes nothing", async ({
        db,
    }) => {
        const before = await fieldJson(db);
        const { result } = await configure(db, {
            lines: [
                { op: "add", axis: "x", steps: 3 },
                { op: "remove", lines: [{ axis: "x", steps: 2 }] },
            ],
        });
        expect(result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "lines.1.lines.0.steps",
            // The line the edit before added counts
            expected: expect.stringContaining(", 3,"),
        });
        expect(await fieldJson(db)).toBe(before);
    });
    it("refuses mixed axes, `to` on several lines, long or blank names and empty settings, naming the parameter", async ({
        db,
    }) => {
        await configure(db, { template: COLLEGE, keep: "none" });
        const before = await fieldJson(db);
        const x = (steps: number) => ({ axis: "x", steps });
        for (const [params, param] of [
            [
                {
                    lines: [
                        {
                            op: "move",
                            lines: [x(8), { axis: "y", steps: 0 }],
                            by: 1,
                        },
                    ],
                },
                "lines.0.lines.1.axis",
            ],
            [
                { lines: [{ op: "move", lines: [x(8), x(16)], to: 4 }] },
                "lines.0.to",
            ],
            [
                {
                    lines: [
                        { op: "update", lines: [x(8)], name: "x".repeat(41) },
                    ],
                },
                "lines.0.name",
            ],
            [
                { lines: [{ op: "add", axis: "x", steps: 3, name: "  " }] },
                "lines.0.name",
            ],
            [
                { lines: [{ op: "update", lines: [x(8)], short_name: " " }] },
                "lines.0.short_name",
            ],
            [{ settings: { name: "   " } }, "settings.name"],
            [
                { settings: { side_names: { side_1: " " } } },
                "settings.side_names.side_1",
            ],
            [{ settings: {} }, "settings"],
            [{ settings: { side_names: {} } }, "settings.side_names"],
            [{ settings: { labels: {} } }, "settings.labels"],
        ] as const) {
            const { result } = await configure(db, params);
            expect(result, JSON.stringify(params)).toMatchObject({
                ok: false,
                code: "invalid_params",
                param,
            });
            expect(isValidResult(result)).toBe(true);
        }
        // Ours say what they take
        for (const params of [
            { lines: [{ op: "move", lines: [x(8), x(16)], to: 4 }] },
            { settings: {} },
        ])
            expect((await configure(db, params)).result).toMatchObject({
                expected: expect.any(String),
            });
        expect(await fieldJson(db)).toBe(before);

        // `to` with a line and its twin, mirrored, moves both
        const twins = await configure(db, {
            lines: [{ op: "move", lines: [x(8), x(-8)], to: 10, mirror: true }],
        });
        expect(twins.result).toMatchObject({ ok: true });
        const after = await getFieldPropertiesInTransaction({ tx: db });
        expect(
            after.xCheckpoints
                .map((c) => c.stepsFromCenterFront)
                .filter((s) => Math.abs(Math.abs(s) - 10) < 0.01),
        ).toHaveLength(2);
        // A step-size warning of 0 turns the warning off, as the panel allows
        expect(
            (await configure(db, { settings: { step_size_warning_inches: 0 } }))
                .result,
        ).toMatchObject({ ok: true });
    });

    it("refuses an agent while the person has the Field panel open; the panel's own template sheet still runs", async ({
        db,
    }) => {
        const before = await fieldJson(db);
        useFieldEditModeStore.setState({ active: true });
        const { result } = await configure(db, { template: COLLEGE });
        expect(result).toMatchObject({
            ok: false,
            code: "busy",
            reason: expect.stringContaining("Field panel"),
        });
        expect(isValidResult(result)).toBe(true);
        expect(await fieldJson(db)).toBe(before);

        const person = await runCommand(
            configureFieldCommand,
            { template: COLLEGE },
            { surface: "person", db, dryRun: false },
        );
        expect(person.result).toMatchObject({ ok: true });
        expect(person.committed).toBe(true);
    });

    it("adds a series of y lines toward the back, as the panel's edits do", async ({
        db,
    }) => {
        await configure(db, { template: COLLEGE, keep: "none" });
        const before = await fieldJson(db);
        expect(
            (
                await configure(db, {
                    lines: [
                        {
                            op: "add_series",
                            axis: "y",
                            every: 2,
                            from: 2,
                            to: 6,
                        },
                    ],
                })
            ).result,
        ).toMatchObject({ ok: true });
        const byCommand = await getFieldPropertiesInTransaction({ tx: db });
        // Behind the front sideline, as the field stores y: negative toward the back
        for (const steps of [-2, -4, -6])
            expect(
                byCommand.yCheckpoints.some(
                    (c) => Math.abs(c.stepsFromCenterFront - steps) < 0.01,
                ),
            ).toBe(true);
        await performUndo(db);
        expect(await fieldJson(db)).toBe(before);
        await applyFieldEdits({
            db,
            edits: [
                {
                    edit: "addCheckpointSeries",
                    args: { axis: "y", every: 2, from: -2, to: -6 },
                },
            ],
        });
        expect(await getFieldPropertiesInTransaction({ tx: db })).toEqual(
            byCommand,
        );
    });

    it("names lines where get_show_summary puts them, and runs the shared checks: playing, Preview and stale revisions", async ({
        db,
    }) => {
        await configure(db, { template: COLLEGE, keep: "none" });
        const show = showOpened("Show");
        const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
        const signal = new AbortController().signal;
        const summary = async () =>
            (await runAgentCall(call("get_show_summary", {}), tools, signal))
                .result as {
                field: { lines: SummaryLines };
                show: { revision: number };
            };
        const read = await summary();
        const back = read.field.lines.y.at(-1)!;
        const run = (args: Record<string, unknown>) =>
            runAgentCall(
                call("configure_field", { show: show.id, ...args }),
                tools,
                signal,
            ).then((r) => r.result);
        const rename = {
            lines: [
                {
                    op: "update",
                    lines: [{ axis: "y", steps: back.steps }],
                    name: "Back line",
                },
            ],
        };
        const before = await fieldJson(db);
        useIsPlayingStore.setState({ isPlaying: true });
        expect(await run(rename)).toMatchObject({ ok: false, code: "playing" });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(await run(rename)).toMatchObject({
            ok: false,
            code: "read_only_view",
        });
        usePreviewModeStore.setState({ isPreview: false });
        expect(await fieldJson(db)).toBe(before);

        expect(
            await run({ expect_revision: read.show.revision, ...rename }),
        ).toMatchObject({ ok: true });
        const again = await summary();
        expect(again.field.lines.y.at(-1)).toMatchObject({
            steps: back.steps,
            name: "Back line",
        });
        expect(
            await run({ expect_revision: read.show.revision, ...rename }),
        ).toMatchObject({ ok: false, code: "stale_revision" });
    });
});
