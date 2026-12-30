/**
 * SQL for `test.use({ seedSql })`: a band big enough to show how the cue lanes read with many
 * performers and many cues (docs/timeline/ui.md, UI-30). 48 performers in five sections, two saved
 * groups, and 15 cues of three kinds over four pages of 16 counts.
 *
 * Beat `n` has id `n`, so a cue on beat 21 starts on count 21.
 */
import { seedShowSql, type SeedPosition } from "./seed.mjs";
import type { ShowData } from "./showData.mjs";

const range = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + i);

export const BAND = {
    trumpets: range(1, 12),
    mellophones: range(13, 8),
    tubas: range(21, 6),
    snares: range(27, 6),
    guard: range(33, 16),
} as const;
/** The saved group "Brass": every trumpet, mellophone and tuba */
export const BRASS = [...BAND.trumpets, ...BAND.mellophones, ...BAND.tubas];
/** The saved group "Soloists": T1 and M1 */
export const SOLOISTS = [BAND.trumpets[0]!, BAND.mellophones[0]!];
export const EVERYONE = [...BRASS, ...BAND.snares, ...BAND.guard];

const SECTIONS = [
    { ids: BAND.trumpets, section: "Trumpet", prefix: "T", y: 300 },
    { ids: BAND.mellophones, section: "Mellophone", prefix: "M", y: 340 },
    { ids: BAND.tubas, section: "Tuba", prefix: "U", y: 380 },
    { ids: BAND.snares, section: "Snare", prefix: "S", y: 420 },
    { ids: BAND.guard, section: "Color Guard", prefix: "G", y: 460 },
] as const;

const at = (dy: number): SeedPosition[] =>
    SECTIONS.flatMap(({ ids, y }) =>
        ids.map((id, i): SeedPosition => [id, 300 + i * 32, y + dy]),
    );

/** The cues, by id. Equipment 1–8, Facing 9–11, Visible 12–15 */
export const BAND_CUES = {
    /** Everyone: horns and flags down for the first four counts */
    everyoneDown: 1,
    /** The guard (a section): flags from count 9 */
    guardFlags: 2,
    /** The brass (a saved group): nothing for eight counts from count 21 */
    brassDown: 3,
    /** G1 to G4, picked by hand: sabres for eight counts from count 25 */
    sabresA: 4,
    /** G5, G6 and G9, picked by hand: sabres for eight counts from count 29 */
    sabresB: 5,
    /** The guard: rifles from count 33 */
    guardRifles: 6,
    /** The soloists (a saved group): nothing from count 41 */
    soloistsDown: 7,
    /** The trumpets (a section): nothing from count 49 */
    trumpetsDown: 8,
    everyoneBack: 9,
    guardLeft: 10,
    everyoneFront: 11,
    guardOff: 12,
    guardOn: 13,
    snaresOff: 14,
    soloistsOff: 15,
} as const;

type SeedCue = readonly [
    id: number,
    type: "equipment" | "facing" | "visible",
    beat: number,
    value: string,
    length: number | null,
    label: string,
    who: readonly number[],
];

const CUES: readonly SeedCue[] = [
    [1, "equipment", 1, "none", 4, "48 performers", EVERYONE],
    [2, "equipment", 9, "flag", null, "Color Guard", BAND.guard],
    [3, "equipment", 21, "none", 8, "Brass", BRASS],
    [4, "equipment", 25, "sabre", 8, "G1–G4", BAND.guard.slice(0, 4)],
    [5, "equipment", 29, "sabre", 8, "G5, G6, G9", [37, 38, 41]],
    [6, "equipment", 33, "rifle", null, "Color Guard", BAND.guard],
    [7, "equipment", 41, "none", null, "Soloists", SOLOISTS],
    [8, "equipment", 49, "none", null, "Trumpet", BAND.trumpets],
    [9, "facing", 17, "back", null, "48 performers", EVERYONE],
    [10, "facing", 25, "side1", null, "Color Guard", BAND.guard],
    [11, "facing", 33, "front", null, "48 performers", EVERYONE],
    [12, "visible", 1, "off", null, "Color Guard", BAND.guard],
    [13, "visible", 9, "on", null, "Color Guard", BAND.guard],
    [14, "visible", 49, "off", null, "Snare", BAND.snares],
    [15, "visible", 57, "off", null, "Soloists", SOLOISTS],
];

/** The band and its saved groups, with no cues */
function bandShowSql(): string[] {
    return [
        ...seedShowSql({
            beats: 64,
            measureStarts: range(0, 16).map((m) => 1 + m * 4),
            pageStarts: [1, 17, 33, 49],
            lastPageCounts: 16,
            marchers: SECTIONS.flatMap(({ ids, section, prefix }) =>
                ids.map((id, i) => ({ id, section, prefix, order: i + 1 })),
            ),
            positions: [at(0), at(16), at(32), at(48), at(64)],
        }),
        "INSERT INTO tags (id, name) VALUES (1, 'Brass'), (2, 'Soloists')",
        `INSERT INTO marcher_tags (marcher_id, tag_id) VALUES ${[
            ...BRASS.map((id) => `(${id}, 1)`),
            ...SOLOISTS.map((id) => `(${id}, 2)`),
        ].join(", ")}`,
    ];
}

/** How many rows one INSERT writes: a show's worth of cues goes in as a few statements */
const INSERT_ROWS = 500;

/** The statements that write `cues` and who each is for */
function cuesSql(cues: readonly SeedCue[]): string[] {
    const sql: string[] = [];
    for (let i = 0; i < cues.length; i += INSERT_ROWS) {
        const some = cues.slice(i, i + INSERT_ROWS);
        sql.push(
            `INSERT INTO cues (id, type, beat_id, value, length, label) VALUES ${some
                .map(
                    ([id, type, beat, value, length, label]) =>
                        `(${id}, '${type}', ${beat}, 'builtin:${type}.${value}', ${length ?? "NULL"}, '${label}')`,
                )
                .join(", ")}`,
            `INSERT INTO cue_marchers (cue_id, marcher_id) VALUES ${some
                .flatMap(([id, , , , , , who]) =>
                    who.map((m) => `(${id}, ${m})`),
                )
                .join(", ")}`,
        );
    }
    return sql;
}

export function bandSeedSql(): string[] {
    return [...bandShowSql(), ...cuesSql(CUES)];
}

/** A seed's show as data (`showData.mts`), for tests and measurements that compile it directly */
function showData(cues: readonly SeedCue[]): ShowData {
    return {
        counts: BAND_COUNTS,
        marchers: SECTIONS.flatMap(({ ids, section, prefix }) =>
            ids.map((id, i) => ({ id, section, prefix, order: i + 1 })),
        ),
        tags: [
            { id: 1, name: "Brass", ids: BRASS },
            { id: 2, name: "Soloists", ids: SOLOISTS },
        ],
        cues: cues.map(([id, type, beat, value, length, label, who]) => ({
            id,
            type,
            beat,
            value: `builtin:${type}.${value}`,
            length,
            transition: null,
            label,
            who,
        })),
    };
}

/** `bandSeedSql`'s show as data */
export const bandShowData = (): ShowData => showData(CUES);

/** How many counts the band's show has */
export const BAND_COUNTS = 64;
const EQUIPMENT_VALUES = ["rifle", "flag", "sabre", "none"] as const;
const FACING_VALUES = ["back", "side1", "front", "side2"] as const;

/**
 * SQL for `test.use({ seedSql })`: the busiest show the cue lanes must stay clear for
 * (docs/timeline/ui.md, UI-33). The same band, where every performer has an Equipment cue and a
 * Facing cue of their own on every one of the 64 counts: 6,144 cues, each for one performer, and
 * each a change from the count before.
 *
 * Equipment cues have ids from 1, a performer's 64 one after the other (performer `p`'s cue on
 * beat `b` is `(p - 1) * 64 + b`); Facing cues follow from 3,073 the same way.
 */
export function denseSeedSql(): string[] {
    return [...bandShowSql(), ...cuesSql(denseCues())];
}

/** `denseSeedSql`'s show as data */
export const denseShowData = (): ShowData => showData(denseCues());

function denseCues(): SeedCue[] {
    const drill = new Map<number, string>(
        SECTIONS.flatMap(({ ids, prefix }) =>
            ids.map((id, i) => [id, `${prefix}${i + 1}`] as const),
        ),
    );
    const cues: SeedCue[] = [];
    let id = 1;
    for (const [type, values] of [
        ["equipment", EQUIPMENT_VALUES],
        ["facing", FACING_VALUES],
    ] as const)
        for (const performer of EVERYONE)
            for (let beat = 1; beat <= BAND_COUNTS; beat++)
                cues.push([
                    id++,
                    type,
                    beat,
                    values[(beat + performer) % values.length]!,
                    null,
                    drill.get(performer)!,
                    [performer],
                ]);
    return cues;
}
