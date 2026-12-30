/**
 * A seeded show as data: what a `seedSql` writes, in a shape a unit test or a measurement can
 * compile directly (the cue compile reads marchers, beats and cues, not a database).
 *
 * Beat `n` has id `n` and is count `n - 1`, as in `seedShowSql`.
 */

/** One stored cue. */
export interface ShowDataCue {
    readonly id: number;
    readonly type: string;
    /** The beat it sits on: count `beat - 1` */
    readonly beat: number;
    /** The value's whole id (`builtin:horn.down`) */
    readonly value: string;
    /** A momentary cue's counts; null for a lasting one */
    readonly length: number | null;
    /** The counts its change takes; null for the value's default */
    readonly transition: number | null;
    readonly label: string;
    readonly who: readonly number[];
}

export interface ShowData {
    /** How many counts (beats after beat 0) the show has */
    readonly counts: number;
    readonly marchers: readonly {
        readonly id: number;
        readonly section: string;
        readonly prefix: string;
        readonly order: number;
    }[];
    /** The saved groups */
    readonly tags: readonly {
        readonly id: number;
        readonly name: string;
        readonly ids: readonly number[];
    }[];
    readonly cues: readonly ShowDataCue[];
}

/** How many rows one INSERT writes */
const INSERT_ROWS = 500;

/** The statements that write a show's saved groups */
export function showDataTagsSql({ tags }: ShowData): string[] {
    if (tags.length === 0) return [];
    return [
        `INSERT INTO tags (id, name) VALUES ${tags
            .map((tag) => `(${tag.id}, '${tag.name}')`)
            .join(", ")}`,
        `INSERT INTO marcher_tags (marcher_id, tag_id) VALUES ${tags
            .flatMap((tag) => tag.ids.map((id) => `(${id}, ${tag.id})`))
            .join(", ")}`,
    ];
}

/** The statements that write a show's cues and who each is for */
export function showDataCuesSql({ cues }: ShowData): string[] {
    const sql: string[] = [];
    for (let i = 0; i < cues.length; i += INSERT_ROWS) {
        const some = cues.slice(i, i + INSERT_ROWS);
        sql.push(
            `INSERT INTO cues (id, type, beat_id, value, length, transition, label) VALUES ${some
                .map(
                    (cue) =>
                        `(${cue.id}, '${cue.type}', ${cue.beat}, '${cue.value}', ${cue.length ?? "NULL"}, ${cue.transition ?? "NULL"}, '${cue.label}')`,
                )
                .join(", ")}`,
        );
        const rows = some.flatMap((cue) =>
            cue.who.map((marcher) => `(${cue.id}, ${marcher})`),
        );
        for (let r = 0; r < rows.length; r += INSERT_ROWS * 4)
            sql.push(
                `INSERT INTO cue_marchers (cue_id, marcher_id) VALUES ${rows
                    .slice(r, r + INSERT_ROWS * 4)
                    .join(", ")}`,
            );
    }
    return sql;
}
