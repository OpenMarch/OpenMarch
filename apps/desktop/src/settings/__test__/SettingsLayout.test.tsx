import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { ThemeProvider } from "@/context/ThemeContext";
import SettingsWindow from "../SettingsWindow";
import SettingsPanel from "../SettingsPanel";
import SettingRow from "../SettingRow";

describe("SettingsPanel", () => {
    it("groups rows under a heading, without a box or rules (like the Inspector)", () => {
        render(
            <SettingsPanel heading="Display">
                <SettingRow label="One">
                    <button>a</button>
                </SettingRow>
                <SettingRow label="Two">
                    <button>b</button>
                </SettingRow>
            </SettingsPanel>,
        );
        const heading = screen.getByRole("heading", {
            level: 2,
            name: "Display",
        });
        expect(heading).toHaveClass("text-h5");
        const group = heading.closest("section")!;
        expect(group).toContainElement(screen.getByText("Two"));
        expect(group.querySelector(".divide-y, .bg-fg-1, .border")).toBeNull();
    });

    it("renders without a heading", () => {
        render(
            <SettingsPanel>
                <SettingRow label="Only">
                    <button>a</button>
                </SettingRow>
            </SettingsPanel>,
        );
        expect(screen.getByText("Only")).toBeVisible();
    });
});

describe("SettingsWindow header", () => {
    beforeEach(() => {
        vi.stubGlobal(
            "ResizeObserver",
            class {
                observe() {}
                unobserve() {}
                disconnect() {}
            },
        );
        Object.assign(window, {
            electron: {
                isMacOS: true,
                getZoomFactor: () => 1,
                getTheme: vi.fn().mockResolvedValue("dark"),
                setTheme: vi.fn(),
                getDefaultFilesDirectory: vi.fn().mockResolvedValue(""),
                getLanguage: vi.fn().mockResolvedValue("en"),
                setLanguage: vi.fn(),
                onSettingsChanged: () => () => {},
                invoke: vi.fn().mockResolvedValue(undefined),
                send: vi.fn(),
                closeWindow: vi.fn(),
                databaseIsReady: vi.fn().mockResolvedValue(false),
                databaseGetPath: vi.fn().mockResolvedValue(""),
            },
        });
    });

    it("shows the section title without a line of description under it", async () => {
        render(
            <TolgeeProvider tolgee={tolgee} fallback="">
                <ThemeProvider>
                    <SettingsWindow />
                </ThemeProvider>
            </TolgeeProvider>,
        );
        const h1 = await screen.findByRole("heading", { level: 1 });
        expect(h1).toHaveClass("text-h4");
        expect(h1.nextElementSibling?.tagName).not.toBe("P");
    });
});
