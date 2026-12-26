/* eslint-disable no-console -- a command-line script: it reports progress */
// cspell:words cffaedfe cafebabf
// Checks that the packages in a packaged app have no native code.
//
//   node scripts/check-no-native-files.mjs release
//
// The nightly packages the Intel Mac app on Apple Silicon, where installing a native package gets
// its Apple Silicon files. The Intel app would then fail to load them on a user's machine.
import fs from "node:fs";
import path from "node:path";

/** How Mac (one processor, then several), Linux and Windows native files start */
const NATIVE = /^(cffaedfe|cefaedfe|cafebabe|cafebabf|7f454c46|4d5a)/;

/** The files in an asar archive, with the first bytes of each */
function* archiveFiles(archive) {
    const fd = fs.openSync(archive);
    const read = (position, length, from = fd) => {
        const bytes = Buffer.alloc(length);
        return bytes.subarray(0, fs.readSync(from, bytes, 0, length, position));
    };
    // Four sizes, the list of files as JSON, then the files one after another
    const sizes = read(0, 16);
    const start = 8 + sizes.readUInt32LE(4);
    const root = JSON.parse(read(16, sizes.readUInt32LE(12)).toString());
    function* walk(folder, parent) {
        for (const [name, entry] of Object.entries(folder.files)) {
            const file = parent ? `${parent}/${name}` : name;
            if (entry.files) yield* walk(entry, file);
            else if (entry.link) continue;
            else if (entry.unpacked) {
                const unpacked = fs.openSync(
                    path.join(`${archive}.unpacked`, file),
                );
                yield [file, read(0, 4, unpacked)];
                fs.closeSync(unpacked);
            } else
                yield [
                    file,
                    read(start + Number(entry.offset), Math.min(4, entry.size)),
                ];
        }
    }
    yield* walk(root, "");
    fs.closeSync(fd);
}

const folder = process.argv[2] ?? "release";
const archives = fs
    .readdirSync(folder, { recursive: true })
    .filter((file) => path.basename(file) === "app.asar")
    .map((file) => path.join(folder, file));
if (archives.length === 0) throw new Error(`no packaged app in "${folder}"`);

for (const archive of archives) {
    const files = [...archiveFiles(archive)];
    const native = files
        .filter(
            ([file, bytes]) =>
                file.endsWith(".node") || NATIVE.test(bytes.toString("hex")),
        )
        .map(([file]) => file);
    if (native.length > 0)
        throw new Error(
            `${archive} has native files:\n  ${native.join("\n  ")}\n` +
                "If the app needs them, package the Intel Mac nightly on an Intel runner again " +
                "(macos-15-intel in nightly.yaml). If not, keep them out of package.json's dependencies.",
        );
    console.log(`${archive}: ${files.length} files, none native`);
}
