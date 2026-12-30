// cspell:words ndarray
/**
 * TEMPORARY (see host.ts). Builds the web preview of the 3D View into
 * `view3d-web/dist`, a static site:
 *
 *   pnpm run view3d-web:dev     # local server
 *   pnpm run view3d-web:build   # then deploy view3d-web/dist
 */
import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { modelImportWorker, ndarrayAliases } from "../vite.modelImport.mjs";

const desktop = path.join(__dirname, "..");

export default defineConfig({
    root: __dirname,
    base: "./",
    // The app's .env files: some modules need VITE_API_URL at load.
    envDir: desktop,
    resolve: {
        alias: [
            ...ndarrayAliases,
            // The window's title bar becomes the preview's show picker.
            {
                find: "@/components/titlebar/TitleBar",
                replacement: path.join(__dirname, "WebTitleBar.tsx"),
            },
            { find: "@", replacement: path.join(desktop, "src") },
            {
                find: "@om-electron",
                replacement: path.join(desktop, "electron"),
            },
        ],
    },
    // A browser, not the desktop app: the quality notice gives browser advice.
    define: {
        "import.meta.env.VITE_VIEW3D_WEB_PREVIEW": JSON.stringify("true"),
    },
    // The model import worker's Draco decoder (fork #998), as the app builds it
    worker: { plugins: () => [modelImportWorker()] },
    plugins: [tailwindcss(), react(), modelImportWorker()],
    server: { fs: { allow: [path.join(desktop, "..", "..")] } },
    build: {
        outDir: "dist",
        emptyOutDir: true,
        // the preview, the guard move scrub page at /scrub/ and the hair page at /hair/
        rollupOptions: {
            input: {
                main: path.join(__dirname, "index.html"),
                scrub: path.join(__dirname, "scrub", "index.html"),
                hair: path.join(__dirname, "hair", "index.html"),
            },
        },
        chunkSizeWarningLimit: 4000,
    },
});
