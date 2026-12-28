import { resolve } from "path";
import { fileURLToPath } from "url";

/**
 * The show named in a launch's command line, as a full path, if there is one. Windows and
 * Linux open a double-clicked show by starting the app with it: as a path, or on Linux as a
 * `file://` address (the installed launcher asks for those with `%U`). A relative path is from
 * `workingDirectory`, the folder that launch was made in.
 */
export function showArgument(
    commandLine: readonly string[],
    workingDirectory: string,
): string | undefined {
    for (const argument of commandLine) {
        // Any other address, such as a sign-in link, isn't a show
        const isAddress = /^(file:|[a-z][a-z\d+.-]+:\/\/)/i.test(argument);
        const path = isAddress ? pathOfAddress(argument) : argument;
        if (path && !path.startsWith("-") && /\.dots$/i.test(path))
            return resolve(workingDirectory, path);
    }
    return undefined;
}

/** The path a `file://` address names, or null for any other address or a malformed one */
function pathOfAddress(address: string): string | null {
    try {
        return fileURLToPath(address);
    } catch {
        return null;
    }
}
