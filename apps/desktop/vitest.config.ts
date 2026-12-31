// cspell:words ndarray
import { faker } from "@faker-js/faker";
import path from "node:path";
import { loadEnv } from "vite";
import { defineConfig } from "vitest/config";
import { ndarrayAliases } from "./vite.modelImport.mjs";

/**
 * Packages the tests load as one file each. Packages that share state (the glTF ones) go in
 * together, or the tests get two copies.
 */
const bundledOnce = {
    enabled: true,
    include: [
        "drizzle-orm",
        "drizzle-orm/relations",
        "drizzle-orm/sqlite-core",
        "drizzle-orm/sqlite-proxy",
        "@phosphor-icons/react",
        "@gltf-transform/core",
        "@gltf-transform/extensions",
        "@gltf-transform/functions",
    ],
    // One copy of React for the icons and everything else
    exclude: ["react", "react-dom"],
};

/**
 * ENVIRONMENT VARIABLES
 *
 * VITEST_ENABLE_HISTORY - Enable history reporter (Tests undo/redo functionality at the cost of much slower tests)
 * VITEST_ENABLE_SQLJS - Enable sql.js database driver
 */

export default defineConfig(() => {
    const env = loadEnv("development", __dirname, "");

    return {
        resolve: {
            alias: [
                { find: "@", replacement: path.join(__dirname, "src") },
                {
                    find: "@om-electron",
                    replacement: path.join(__dirname, "electron"),
                },
                ...ndarrayAliases,
            ],
            extensions: [".js", ".ts", ".jsx", ".tsx", ".json"],
        },
        define: Object.fromEntries(
            Object.entries(env)
                .filter(([key]) => key.startsWith("VITE_"))
                .map(([key, value]) => [
                    `import.meta.env.${key}`,
                    JSON.stringify(value),
                ]),
        ),
        test: {
            // Enable Node.js built-in modules
            globals: true,
            setupFiles: ["./vitest.setup.ts"],
            globalSetup: ["./src/test/globalSetup.ts"],
            include: ["**/__test__/**.test.ts?(x)"],
            coverage: {
                reporter: ["text", "json", "json-summary", "html"],
                reportOnFailure: true,
            },
            // Each test file runs in its own process, which would otherwise open every small
            // file of these packages again: 0.4 s for drizzle-orm and 2 s for the icons. Vite
            // bundles each once and keeps it in node_modules/.vite.
            deps: {
                optimizer: {
                    client: bundledOnce,
                    ssr: bundledOnce,
                },
            },
            // Its icons then come from the bundle too
            server: { deps: { inline: ["@openmarch/ui"] } },
            slowTestThreshold: 1000 * 10, // 10 seconds

            pool: "forks",
            environment: "jsdom",
            testTimeout: 10 * 60 * 1000, // 10 minute global timeout for all tests
            // Hooks make whole shows on disk, a commit for each migration statement: on Windows that takes
            // several seconds, more than the default 10 on a busy machine
            hookTimeout: 2 * 60 * 1000,
        },
    };
});
