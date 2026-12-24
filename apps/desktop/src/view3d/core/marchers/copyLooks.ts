/**
 * Copies single performers' looks from another show ("Copy looks from another
 * show"), so the same people look the same in this season's second show.
 * Performers are matched by drill number. What is automatic in the other show
 * is copied too, as the roll it is drawn from (`seed`): marcher IDs differ
 * between shows, and the ID alone would draw someone else. Pure.
 */
import {
    RESET_PERSON,
    isPicked,
    parsePersonJson,
    type PeopleChange,
    type PersonPatch,
    type PersonPicks,
} from "./person";

/** One performer in the show copied from. */
export interface ShowLook {
    /** Their marcher ID in that show. */
    id: number;
    drillNumber: string;
    /** Their `view3d_people` row's JSON, or null when nothing was picked. */
    picks: string | null;
}

/** What is read from the show copied from. */
export interface ShowLooks {
    /** The show's file name, without `.dots`. */
    name: string;
    performers: ShowLook[];
}

export interface CopyRow {
    id: number;
    /** Their picks once copied. */
    after: PersonPicks;
    /** Someone changed them by hand in this show. */
    edited: boolean;
}

export interface CopyPlan {
    /** Performers who would look different, or have other picks. */
    changes: CopyRow[];
    /** Performers who already have the same look there and here. */
    same: number[];
    /** Performers with a drill number the other show doesn't have. */
    missing: number[];
}

/** What copying from `there` would do to the performers here. */
export function planCopy(
    here: readonly { id: number; drillNumber: string; picks: PersonPicks }[],
    there: readonly ShowLook[],
): CopyPlan {
    const byNumber = new Map(there.map((look) => [look.drillNumber, look]));
    const plan: CopyPlan = { changes: [], same: [], missing: [] };
    for (const { id, drillNumber, picks } of here) {
        const look = byNumber.get(drillNumber);
        if (!look) {
            plan.missing.push(id);
            continue;
        }
        const theirs = look.picks === null ? {} : parsePersonJson(look.picks);
        const seed = theirs.seed ?? look.id;
        const after: PersonPicks = { ...theirs, seed };
        // What their own ID draws needs no roll
        if (seed === id) delete after.seed;
        if (samePicks(picks, after)) plan.same.push(id);
        else plan.changes.push({ id, after, edited: isPicked(picks) });
    }
    return plan;
}

const samePicks = (a: PersonPicks, b: PersonPicks): boolean =>
    (Object.keys(RESET_PERSON) as (keyof PersonPicks)[]).every(
        (key) => a[key] === b[key],
    );

/** The change that makes `rows` so, whatever they had. */
export const copyChange = (rows: readonly CopyRow[]): PeopleChange =>
    rows.map(({ id, after }) => ({
        marcherId: id,
        patch: { ...RESET_PERSON, ...(after as PersonPatch) },
    }));
