// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import type { MenuItemConstructorOptions } from "electron";

// The template needs only `app.name` from Electron; the main process and the 3D View only for clicks
vi.mock("electron", () => ({
    app: { name: "OpenMarch", isPackaged: true },
    BaseWindow: class {},
    dialog: {},
    Menu: {
        // Stands in for Electron's: the template's items, found by id
        buildFromTemplate: (template: MenuItemConstructorOptions[]) => ({
            getMenuItemById(id: string) {
                const find = (
                    entries: MenuItemConstructorOptions[],
                ): MenuItemConstructorOptions | null => {
                    for (const entry of entries) {
                        if (entry.id === id) return entry;
                        const inner = Array.isArray(entry.submenu)
                            ? find(entry.submenu)
                            : null;
                        if (inner) return inner;
                    }
                    return null;
                };
                return find(template);
            },
        }),
    },
    shell: {},
}));
vi.mock("../index", () => ({}));
vi.mock("../view3dWindow", () => ({ openView3dWindow: vi.fn() }));

const {
    applicationMenuTemplate,
    buildApplicationMenu,
    FILE_CLOSE_ID,
    FILE_EXPORT_ID,
    VIEW_RELOAD_ID,
} = await import("../application-menu");

type Template = MenuItemConstructorOptions[];

const menu = (template: Template, label: string) => {
    const found = template.find((item) => item.label === label);
    if (!found) throw new Error(`no ${label} menu`);
    return found;
};
const items = (template: Template, label: string) =>
    (menu(template, label).submenu as Template).filter(
        (item) => item.type !== "separator",
    );
const labels = (template: Template, label: string) =>
    items(template, label).map((item) => item.label);
const item = (template: Template, menuLabel: string, label: string) =>
    items(template, menuLabel).find((entry) => entry.label === label);

const mac = (
    options: Partial<Parameters<typeof applicationMenuTemplate>[0]> = {},
) => applicationMenuTemplate({ basic: false, isMacOS: true, ...options });
const other = (
    options: Partial<Parameters<typeof applicationMenuTemplate>[0]> = {},
) => applicationMenuTemplate({ basic: false, isMacOS: false, ...options });

describe("the application menu", () => {
    it("closes with Cmd+W / Ctrl+W from File on every system", () => {
        for (const template of [mac(), other()])
            expect(item(template, "File", "Close")?.accelerator).toBe(
                "CommandOrControl+W",
            );
    });

    it("greys out Close whenever it would do nothing, asking each time", () => {
        let enabled = false;
        const close = buildApplicationMenu({
            closeEnabled: () => enabled,
        }).getMenuItemById(FILE_CLOSE_ID);
        expect(close?.label).toBe("Close");
        expect(close?.enabled).toBe(false);
        enabled = true;
        expect(close?.enabled).toBe(true);
    });

    it("has Export in File on every system, greyed out while no show is open", () => {
        for (const template of [mac(), other()])
            expect(labels(template, "File")).toContain("Export…");
        let enabled = false;
        const exportItem = buildApplicationMenu({
            exportEnabled: () => enabled,
        }).getMenuItemById(FILE_EXPORT_ID);
        expect(exportItem?.label).toBe("Export…");
        expect(exportItem?.enabled).toBe(false);
        enabled = true;
        expect(exportItem?.enabled).toBe(true);
    });

    it("greys out Reload while it would delete a new show, asking each time", () => {
        let enabled = false;
        const reload = buildApplicationMenu({
            reloadEnabled: () => enabled,
        }).getMenuItemById(VIEW_RELOAD_ID);
        expect(reload?.label).toBe("Reload");
        expect(reload?.enabled).toBe(false);
        enabled = true;
        expect(reload?.enabled).toBe(true);
    });

    it("puts Settings in the app menu on macOS and in File elsewhere", () => {
        expect(item(mac(), "OpenMarch", "Settings…")?.accelerator).toBe(
            "CommandOrControl+,",
        );
        expect(labels(mac(), "File")).not.toContain("Settings…");
        expect(item(other(), "File", "Settings…")?.accelerator).toBe(
            "CommandOrControl+,",
        );
    });

    it("quits from File on Windows (Exit) and Linux (Quit), and from the app menu on macOS", () => {
        expect(item(other({ isWindows: true }), "File", "Exit")?.role).toBe(
            "quit",
        );
        expect(item(other({ isWindows: false }), "File", "Quit")?.role).toBe(
            "quit",
        );
        expect(labels(mac(), "File")).not.toContain("Exit");
        expect(labels(mac(), "File")).not.toContain("Quit");
    });

    it("makes the macOS Window menu the system's, so it lists the open windows", () => {
        const window = menu(mac(), "Window");
        expect(window.role).toBe("window");
        expect(
            (window.submenu as Template).some(
                (entry) => entry.role === "window",
            ),
        ).toBe(false);
    });

    it("maximizes on Windows and Linux instead of the macOS-only Zoom", () => {
        expect(labels(other(), "Window")).toEqual(["Minimize", "Maximize"]);
        expect(menu(other(), "Window").role).toBeUndefined();
    });

    it("has Reload in every build, and the other developer items only in development builds", () => {
        const roles = (template: Template) =>
            items(template, "View").map((entry) => entry.role);
        for (const template of [mac(), other()]) {
            expect(roles(template)).toContain("reload");
            expect(roles(template)).not.toContain("forceReload");
            expect(roles(template)).not.toContain("toggleDevTools");
        }
        expect(roles(mac({ developer: true }))).toEqual(
            expect.arrayContaining(["reload", "forceReload", "toggleDevTools"]),
        );
    });

    it("lists the recent shows under Open Recent, moved ones greyed out", () => {
        const recent = item(
            mac({
                recentFiles: [
                    { path: "/a/Fall.dots", name: "Fall.dots" },
                    { path: "/b/Old.dots", name: "Old.dots", isMissing: true },
                ],
            }),
            "File",
            "Open Recent",
        );
        expect(recent?.enabled).toBe(true);
        expect(
            (recent?.submenu as Template).map((entry) => [
                entry.label,
                entry.enabled,
            ]),
        ).toEqual([
            ["Fall.dots", true],
            ["Old.dots", false],
        ]);
        expect(item(mac(), "File", "Open Recent")?.enabled).toBe(false);
    });
});
