// cspell:words mcpb anysphere deeplink
import { describe, expect, it } from "vitest";
import {
    claudeCodeCommand,
    cursorInstallLink,
    genericConfig,
    mcpbManifest,
    relayCommandFor,
    shellQuote,
    vscodeInstallLink,
    type AgentConnection,
} from "../clientSetup";

/** How each agent app connects (ADR 0022 §2 "Client setup") */

const relay: AgentConnection = {
    kind: "relay",
    relay: {
        command: "/Applications/OpenMarch.app/Contents/MacOS/OpenMarch",
        args: ["--mcp-stdio"],
    },
};
const url: AgentConnection = {
    kind: "url",
    route: { url: "http://127.0.0.1:6272/mcp", token: "tok_123" },
};

describe("the relay command", () => {
    const base = {
        execPath: "/opt/OpenMarch/openmarch",
        isPackaged: true,
        appPath: "/opt/OpenMarch/resources/app.asar",
        env: {},
    };

    it("is the app's own executable with --mcp-stdio", () => {
        expect(relayCommandFor({ ...base, platform: "darwin" })).toEqual({
            command: "/opt/OpenMarch/openmarch",
            args: ["--mcp-stdio"],
        });
    });

    it("names the AppImage, not its temporary mount, and the snap by /snap/bin", () => {
        expect(
            relayCommandFor({
                ...base,
                platform: "linux",
                execPath: "/tmp/.mount_OpenMaXyz/openmarch",
                env: { APPIMAGE: "/home/me/Apps/OpenMarch.AppImage" },
            }),
        ).toEqual({
            command: "/home/me/Apps/OpenMarch.AppImage",
            // Runs with no display (a terminal, a remote session)
            args: ["--mcp-stdio", "--ozone-platform=headless"],
        });
        expect(
            relayCommandFor({
                ...base,
                platform: "linux",
                env: { SNAP: "/snap/openmarch/12", SNAP_NAME: "openmarch" },
            }).command,
        ).toBe("/snap/bin/openmarch");
    });

    it("runs the app's folder when not packaged", () => {
        expect(
            relayCommandFor({ ...base, platform: "darwin", isPackaged: false })
                .args,
        ).toEqual(["/opt/OpenMarch/resources/app.asar", "--mcp-stdio"]);
    });
});

describe("client setup", () => {
    it("Cursor's link carries the server as base64 JSON", () => {
        const link = new URL(cursorInstallLink(relay));
        expect(link.protocol).toBe("cursor:");
        expect(link.searchParams.get("name")).toBe("openmarch");
        expect(JSON.parse(atob(link.searchParams.get("config")!))).toEqual({
            command: relay.relay.command,
            args: ["--mcp-stdio"],
        });
    });

    it("VS Code's link carries the server as JSON, typed http for the URL route", () => {
        const decode = (link: string) =>
            JSON.parse(
                decodeURIComponent(link.slice("vscode:mcp/install?".length)),
            );
        expect(decode(vscodeInstallLink(relay))).toEqual({
            name: "openmarch",
            command: relay.relay.command,
            args: ["--mcp-stdio"],
        });
        expect(decode(vscodeInstallLink(url))).toEqual({
            name: "openmarch",
            type: "http",
            url: "http://127.0.0.1:6272/mcp",
            headers: { Authorization: "Bearer tok_123" },
        });
    });

    it("Claude Code's command quotes paths with spaces", () => {
        expect(
            claudeCodeCommand(
                {
                    kind: "relay",
                    relay: {
                        command: "/Apps/Open March/om",
                        args: ["--mcp-stdio"],
                    },
                },
                "darwin",
            ),
        ).toBe(
            "claude mcp add --scope user openmarch -- '/Apps/Open March/om' --mcp-stdio",
        );
        expect(claudeCodeCommand(url, "win32")).toBe(
            'claude mcp add --scope user --transport http openmarch http://127.0.0.1:6272/mcp --header "Authorization: Bearer tok_123"',
        );
        expect(shellQuote("it's", "linux")).toBe(`'it'\\''s'`);
        expect(shellQuote("C:\\Program Files\\OpenMarch", "win32")).toBe(
            '"C:\\Program Files\\OpenMarch"',
        );
        expect(shellQuote("C:\\My Apps\\", "win32")).toBe('"C:\\My Apps\\\\"');
        expect(() => shellQuote('a "b"', "win32")).toThrow();
    });

    it("other apps get mcpServers JSON", () => {
        expect(JSON.parse(genericConfig(relay))).toEqual({
            mcpServers: {
                openmarch: {
                    command: relay.relay.command,
                    args: ["--mcp-stdio"],
                },
            },
        });
    });

    it("Claude Desktop's bundle runs the bundled Node relay on this install's socket", () => {
        const manifest = mcpbManifest({
            version: "0.2.0",
            description: "Lets Claude work on the show.",
            socketPath:
                "/Users/me/Library/Application Support/OpenMarch/agents/mcp.sock",
            messages: {
                notRunning: "Open it.",
                connectionLost: "Lost.",
                notOwned: "Not yours.",
            },
        }) as {
            manifest_version: string;
            server: {
                type: string;
                entry_point: string;
                mcp_config: { command: string; args: string[] };
            };
        };
        expect(manifest.manifest_version).toBe("0.3");
        expect(manifest.server.type).toBe("node");
        expect(manifest.server.entry_point).toBe("server/relay.js");
        expect(manifest.server.mcp_config.command).toBe("node");
        expect(manifest.server.mcp_config.args.slice(0, 3)).toEqual([
            "${__dirname}/server/relay.js",
            "--socket",
            "/Users/me/Library/Application Support/OpenMarch/agents/mcp.sock",
        ]);
    });
});
