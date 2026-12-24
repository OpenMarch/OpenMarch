import { app } from "electron";
import Store from "electron-store";
import * as path from "path";
import { localDay } from "../../../src/utilities/webLibrary";

const store = new Store();

/** The open show's file, or undefined when none is open */
const showPath = () => store.get("databasePath") as string | undefined;

/** The open show's file name without its folder or extension */
export function exportShowName(): string {
    const file = showPath();
    return file ? path.parse(file).name : "untitled";
}

/**
 * Where an export's save dialog starts: beside the show, named for the show and today's date,
 * then `suffix` (e.g. "-charts" or ".mp4").
 */
export function defaultExportPath(
    suffix: string,
    showName = exportShowName(),
): string {
    const file = showPath();
    return path.join(
        file ? path.dirname(file) : app.getPath("documents"),
        `${showName}-${exportDate()}${suffix}`,
    );
}

/** Today by this computer's clock, as export file names write it ("YYYY-MM-DD") */
export const exportDate = () => localDay(Date.now());
