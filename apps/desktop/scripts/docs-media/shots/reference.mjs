// The Reference chapter (guides/reference/*).
import { settingsWindow } from "./start.mjs";

const shots = [
    {
        id: "reference-agents-settings",
        kind: "still",
        // Settings › Experimental with AI agents turned on: the switch, the status and the
        // one-click installs (#1504)
        async setup(ctx) {
            await ctx.wait(2000);
            const framed = await settingsWindow(ctx, "Experimental");
            const settings = framed.target;
            await settings.locator("#agents-enabled").click();
            await settings.getByTestId("agents-status").waitFor();
            await settings.getByText("Ready.", { exact: false }).waitFor();
            await settings.evaluate(() => document.activeElement?.blur());
            await ctx.wait(500);
            // From the section's title to the VS Code row: the commands below name this
            // machine's paths
            const vscode = await settings
                .getByRole("button", { name: "Add to VS Code" })
                .boundingBox();
            const title = await settings
                .getByRole("heading", { name: "Experimental", exact: true })
                .boundingBox();
            const pad = 16;
            const y = Math.max(0, Math.floor(title.y - pad));
            const x = Math.max(0, Math.floor(title.x - pad));
            return {
                target: settings,
                box: {
                    x,
                    y,
                    width: framed.box.width - x,
                    height: Math.min(
                        framed.box.height - y,
                        Math.ceil(vscode.y + vscode.height + 24 - y),
                    ),
                },
            };
        },
    },
    {
        id: "reference-shortcut-settings",
        kind: "still",
        // Settings › Keyboard shortcuts, where any action's keys can be changed
        async setup(ctx) {
            await ctx.wait(2000);
            const framed = await settingsWindow(ctx, "Keyboard shortcuts");
            // A few rows with their keys, rather than the File group's menu-only actions
            await framed.target
                .getByPlaceholder("Search shortcuts")
                .fill("play");
            await ctx.wait(600);
            await framed.target.evaluate(() => document.activeElement?.blur());
            const settings = framed.target;
            // One row changed (Play on from the start flag loses its key), so the row shows its
            // + and the arrow that puts the default back
            const half = settings.locator("li", {
                hasText: "Play on from the start flag",
            });
            await half.hover({ timeout: 5000 });
            await ctx.wait(300);
            await half
                .getByRole("button", { name: /^Remove/ })
                .first()
                .click()
                .catch(() => {});
            await ctx.wait(500);
            // The pointer on a row that has a key, so its × and + show
            const row = settings.locator("li", {
                hasText: "Play from playhead / pause",
            });
            const r = await row.boundingBox();
            const at = { x: r.x + r.width - 140, y: r.y + r.height / 2 };
            await settings.mouse.move(at.x, at.y);
            await ctx.wait(500);
            // The list and its search box, without the settings sidebar
            const list = await row.evaluate((li) => {
                const ul = li.closest("ul");
                const a = ul.getBoundingClientRect();
                const search = document
                    .querySelector('input[placeholder="Search shortcuts"]')
                    .getBoundingClientRect();
                return {
                    x: Math.min(a.x, search.x),
                    y: search.y,
                    right: Math.max(a.right, search.right),
                    bottom: a.bottom,
                };
            });
            const pad = 12;
            const x = Math.max(0, Math.floor(list.x - pad));
            const y = Math.max(0, Math.floor(list.y - pad));
            // The pointer drawn on that row, so the reader sees why it shows × and +
            await settings.evaluate(
                ([frame, p]) => {
                    window.__docsOverlay.setFrame(frame);
                    window.__docsOverlay.enable();
                    window.__docsOverlay.place(p.x, p.y);
                },
                [framed.box, at],
            );
            await ctx.wait(300);
            return {
                target: settings,
                box: {
                    x,
                    y,
                    width:
                        Math.min(
                            framed.box.width,
                            Math.ceil(list.right + pad),
                        ) - x,
                    height:
                        Math.min(
                            framed.box.height,
                            Math.ceil(list.bottom + pad),
                        ) - y,
                },
            };
        },
    },
    {
        id: "reference-change-shortcut",
        kind: "still",
        // The command palette with metronome typed, the pointer on the highlighted row's gear
        // and its tooltip, Change shortcut… (#1496)
        async setup({ page, wait, around, union }) {
            // The demo is a 0.1.7 show: confirm its conversion if the app asks
            for (let i = 0; i < 120; i++) {
                const ready = await page.evaluate(
                    () => (window.fieldTest?.marchers().length ?? 0) > 0,
                );
                if (ready) break;
                const confirm = page.getByRole("button", { name: "Confirm" });
                if (await confirm.isVisible().catch(() => false))
                    await confirm.click().catch(() => {});
                await wait(500);
            }
            await wait(1500);
            await page.keyboard.press("Control+KeyK");
            await wait(800);
            await page.keyboard.type("metronome", { delay: 60 });
            await wait(1000);
            await page
                .getByRole("option", { name: /Toggle metronome/ })
                .getByTestId("change-shortcut-button")
                .hover();
            await page.getByRole("tooltip").first().waitFor({ timeout: 5000 });
            await wait(500);
            // The tooltip as drawn: Radix's role="tooltip" node is a hidden copy for screen readers
            const tip = page
                .locator("[data-radix-popper-content-wrapper]")
                .last();
            const dialog = page.getByRole("dialog").last();
            return {
                box: union(await around(dialog, 10), await around(tip, 10)),
            };
        },
    },
];

export default shots;
