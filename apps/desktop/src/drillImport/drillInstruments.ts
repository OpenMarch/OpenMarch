/**
 * The section a drill's performer gets from what it holds. The 3D View draws a marcher's
 * section's instrument (`view3d/core/instruments/catalog.ts`) unless an Equipment cue names
 * another piece, so the instrument the source assigns (`DrillPerformerChange.instrument`) becomes
 * the section. Pure: no database.
 *
 * - A performer's instrument is the first one its equipment changes name, at count 0 or later
 *   (a guard who picks a flag up on count 16 is in the Flag section, and holds nothing until
 *   then by its count-0 Equipment cue).
 * - A section the source names that OpenMarch knows is kept when it holds the same kind of thing
 *   (a horn, a drum, a flag, a rifle): a euphonium the source numbers as a baritone stays a
 *   euphonium. Otherwise the instrument's section wins.
 * - The sabre has no section of its own: a sabre player is in the Rifle section, the nearest
 *   guard section, and holds the sabre by the Equipment cue the drill's equipment change becomes
 *   (`planDrillCues.ts`: a sabre isn't the Rifle section's usual equipment, so even the one at
 *   count 0 is cued). The 3D View draws the piece a cue names (`equipmentSpans.ts`).
 * - A baton is the Twirler section and a drum major's baton the Drum Major section. No Equipment
 *   cue carries either, so the import names them in its notice (`planDrillCues.ts`), as it does an
 *   air blade or a small guard prop, which have no section either (`DRILL_EQUIPMENT`).
 */
import type { DrillInstrument, DrillShow } from "@openmarch/drill-interop";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";

/** The OpenMarch section each instrument draws as. */
const INSTRUMENT_SECTION: Readonly<Record<DrillInstrument, string>> = {
    piccolo: "Piccolo",
    flute: "Flute",
    clarinet: "Clarinet",
    "bass clarinet": "Bass Clarinet",
    "alto sax": "Alto Sax",
    "tenor sax": "Tenor Sax",
    "bari sax": "Bari Sax",
    trumpet: "Trumpet",
    mellophone: "Mellophone",
    baritone: "Baritone",
    trombone: "Trombone",
    tuba: "Tuba",
    snare: "Snare",
    tenors: "Tenors",
    "bass drum": "Bass Drum",
    cymbals: "Cymbals",
    flag: "Flag",
    rifle: "Rifle",
    // no section carries a sabre: the Rifle section, with an Equipment cue for the sabre
    sabre: "Rifle",
    // no Equipment cue carries these: the section is drawn holding nothing, and the import
    // names the piece in its notice
    baton: "Twirler",
    "drum major baton": "Drum Major",
};

/** The section that draws `instrument` */
export const sectionForInstrument = (instrument: DrillInstrument): string =>
    INSTRUMENT_SECTION[instrument];

/** Each performer's first instrument, by performer id. */
export function firstInstruments(
    show: Pick<DrillShow, "changes">,
): Map<string, DrillInstrument> {
    const out = new Map<string, DrillInstrument>();
    // changes are in count order
    for (const change of show.changes ?? []) {
        if (change.kind !== "equipment" || !change.instrument) continue;
        if (!out.has(change.performerId))
            out.set(change.performerId, change.instrument);
    }
    return out;
}

/**
 * The section for a performer whose source section resolves to `named` ("Other" when OpenMarch
 * doesn't know it) and who holds `instrument`.
 */
export function sectionOfInstrument(
    named: string,
    instrument: DrillInstrument | undefined,
): string {
    if (!instrument) return named;
    const section = INSTRUMENT_SECTION[instrument];
    if (
        named !== "Other" &&
        sectionCueCarry(named) === sectionCueCarry(section)
    )
        return named;
    return section;
}
