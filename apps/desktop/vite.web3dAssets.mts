import fs from "node:fs/promises";
import path from "node:path";
import { gzipSync } from "node:zlib";
import type { Plugin } from "vite";
import { PACKED_SUFFIX } from "./src/view3d/window/packedSuffix";

const PACKED = /\/src\/view3d\/assets\/.*\.(?:glb|bin|json)\?url$/;

/**
 * Packs the 3D View's models, animation clips and tables with gzip, for the web editor. The site
 * would send models as they are, and a browser stores a file at its unpacked size whatever way it
 * was sent. `src/view3d/window/assetFiles.ts` unpacks them.
 */
export const packed3dAssets = (): Plugin => ({
    name: "openmarch-packed-3d-assets",
    apply: "build",
    enforce: "pre",
    load: {
        filter: { id: PACKED },
        async handler(id) {
            const file = id.slice(0, -"?url".length);
            const packed = this.emitFile({
                type: "asset",
                name: `${path.basename(file)}${PACKED_SUFFIX}`,
                originalFileName: path.relative(import.meta.dirname, file),
                source: gzipSync(await fs.readFile(file), { level: 9 }),
            });
            return `export default import.meta.ROLLUP_FILE_URL_${packed};`;
        },
    },
});
