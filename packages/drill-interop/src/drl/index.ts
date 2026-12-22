import { readDrlDocument } from "./drlDocument";
import { drlToDrillShow } from "./drlShow";
import type { DrillShow } from "../types";

export { readDrlDocument, type DrlDocument } from "./drlDocument";
export { drlToDrillShow, followGroups, DRL_STEPS_PER_UNIT } from "./drlShow";
export { TextArchiveError } from "./textArchive";

/**
 * Reads a `.drl` drill document (a text archive written by a third-party drill
 * designer) into a normalized {@link DrillShow}, including drawn paths and
 * follow-the-leader groups. Throws `TextArchiveError` when the file doesn't
 * match the known layout.
 */
export function parseDrlDocument(input: Uint8Array | string): DrillShow {
    return drlToDrillShow(readDrlDocument(input));
}
