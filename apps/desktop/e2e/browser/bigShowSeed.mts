/**
 * A big show for the Animate timeline's consolidated rows: 250 performers in 13 sections over
 * 100 pages of 16 counts (1,600 counts, three movements' worth), with several thousand cues in
 * the mix a real show has:
 *
 * - **Winds** mostly in unison by family (Brass, Woodwind): horns down and up again, some section
 *   splits (one section down, the rest trail), sections or small groups going down one after
 *   another, a family but a few, and horn pops that end.
 * - **Battery** sticks in and down, together and by section, with visuals that repeat.
 * - **Guard** work that ends: unison tosses and spins, two groups, all but a few, repeats,
 *   ripples (even and uneven, forward and back, with and without rests), phrases passed down the
 *   line (canons), and some pages where everyone does their own thing.
 * - Equipment (the rifle line holds rifles by an Equipment cue, as the band seed's guard does,
 *   flags in the second movement, and six sabres come out in the third), Facing, Posture and
 *   Visible cues of the same kinds.
 *
 * `bigShowData()` is the show as data, for unit tests and measurements that compile it directly;
 * `bigShowSeedSql()` is the same show for `test.use({ seedSql })`. Both are the same every time:
 * the mix comes from a fixed seed.
 *
 * Beat `n` has id `n`, so a cue on beat 21 starts on count 21 (count 20, counting from 0).
 */
import { seedShowSql, type SeedPosition } from "./seed.mjs";
import {
    showDataCuesSql,
    showDataTagsSql,
    type ShowData,
    type ShowDataCue,
} from "./showData.mjs";

export const BIG_PAGE_COUNTS = 16;
export const BIG_PAGES = 100;
export const BIG_COUNTS = BIG_PAGE_COUNTS * BIG_PAGES;
/** The movements, as the pages each starts and ends on (counting pages from 0) */
export const BIG_MOVEMENTS = [
    [0, 36],
    [36, 66],
    [66, 100],
] as const;

const SECTIONS = [
    ["Flute", "F", 22],
    ["Clarinet", "C", 28],
    ["Alto Sax", "A", 24],
    ["Trumpet", "T", 36],
    ["Mellophone", "M", 20],
    ["Trombone", "O", 24],
    ["Baritone", "B", 16],
    ["Tuba", "U", 16],
    ["Snare", "S", 9],
    ["Tenors", "Q", 5],
    ["Bass Drum", "D", 6],
    ["Cymbals", "CY", 6],
    ["Color Guard", "G", 38],
] as const;

type SectionName = (typeof SECTIONS)[number][0];

const range = (from: number, count: number) =>
    Array.from({ length: count }, (_, i) => from + i);

/** Each section's performers, ids running on from 1 in the order above */
export const BIG_SECTIONS = (() => {
    let next = 1;
    const out = {} as Record<SectionName, number[]>;
    for (const [name, , size] of SECTIONS) {
        out[name] = range(next, size);
        next += size;
    }
    return out;
})();

const of = (...names: SectionName[]) =>
    names.flatMap((name) => BIG_SECTIONS[name]);

export const BIG_WOODWINDS = of("Flute", "Clarinet", "Alto Sax");
export const BIG_BRASS = of(
    "Trumpet",
    "Mellophone",
    "Trombone",
    "Baritone",
    "Tuba",
);
export const BIG_BATTERY = of("Snare", "Tenors", "Bass Drum", "Cymbals");
export const BIG_GUARD = BIG_SECTIONS["Color Guard"];
/** The saved group "Flags": G1 to G28 */
export const BIG_FLAGS = BIG_GUARD.slice(0, 28);
/** The saved group "Rifles": G29 to G38, who hold rifles by an Equipment cue */
export const BIG_RIFLES = BIG_GUARD.slice(28);
/** The saved group "Sabres": G1 to G6, who hold sabres for part of the third movement */
export const BIG_SABRES = BIG_GUARD.slice(0, 6);
/** The saved group "Soloists": T1, M1 and A1 */
export const BIG_SOLOISTS = [
    BIG_SECTIONS.Trumpet[0]!,
    BIG_SECTIONS.Mellophone[0]!,
    BIG_SECTIONS["Alto Sax"][0]!,
];
export const BIG_EVERYONE = [
    ...BIG_WOODWINDS,
    ...BIG_BRASS,
    ...BIG_BATTERY,
    ...BIG_GUARD,
];

const TAGS = [
    { id: 1, name: "Flags", ids: BIG_FLAGS },
    { id: 2, name: "Rifles", ids: BIG_RIFLES },
    { id: 3, name: "Sabres", ids: BIG_SABRES },
    { id: 4, name: "Soloists", ids: BIG_SOLOISTS },
];

/** The first count of page `p` (from 0) */
const pageStart = (p: number) => p * BIG_PAGE_COUNTS;
/** How much goes on over page `p`: quiet openings, loud closers */
const heat = (p: number) =>
    p < 4
        ? 0.5
        : p >= 36 && p < 46
          ? 0.35
          : p >= 92
            ? 1.5
            : p >= 30 && p < 36
              ? 1.35
              : p >= 58 && p < 66
                ? 1.3
                : 1;

function makeCues(): ShowDataCue[] {
    let seed = 11;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const pick = <T,>(list: readonly T[]): T =>
        list[Math.floor(rnd() * list.length)]!;
    const chance = (p: number) => rnd() < p;

    const cues: ShowDataCue[] = [];
    function add(
        type: string,
        count: number,
        value: string,
        who: readonly number[],
        label: string,
        extra: { length?: number; transition?: number } = {},
    ) {
        if (who.length === 0 || count < 0 || count >= BIG_COUNTS) return;
        const length =
            extra.length === undefined
                ? null
                : Math.max(1, Math.min(extra.length, BIG_COUNTS - count));
        cues.push({
            id: cues.length + 1,
            type,
            beat: count + 1,
            value: `builtin:${value}`,
            length,
            transition: extra.transition ?? null,
            label,
            who,
        });
    }
    const position = (
        count: number,
        value: string,
        who: readonly number[],
        label: string,
        extra?: { length?: number; transition?: number },
    ) => add("position", count, value, who, label, extra);

    /** `who` in groups of `size`, in order, or from the far end */
    const inGroups = (
        who: readonly number[],
        size: number,
        reverse: boolean,
    ) => {
        const line = reverse ? [...who].reverse() : who;
        const groups: number[][] = [];
        for (let i = 0; i < line.length; i += size)
            groups.push(line.slice(i, i + size));
        return groups;
    };

    // ------------------------------------------------------------------ winds: Position
    const windFamilies = [
        {
            name: "Woodwind",
            ids: BIG_WOODWINDS,
            sections: ["Flute", "Clarinet", "Alto Sax"] as SectionName[],
        },
        {
            name: "Brass",
            ids: BIG_BRASS,
            sections: [
                "Trumpet",
                "Mellophone",
                "Trombone",
                "Baritone",
                "Tuba",
            ] as SectionName[],
        },
    ];
    for (const family of windFamilies) {
        let busy = 0;
        for (let p = 0; p < BIG_PAGES; p++) {
            const start = pageStart(p);
            if (start < busy || !chance(0.42 * heat(p))) continue;
            const c = start + pick([0, 0, 4, 8]);
            const r = rnd();
            const up = (at: number) => {
                position(at, "horn.up", family.ids, family.name);
                busy = at;
            };
            if (r < 0.26) {
                // Together: down, and up again later
                position(
                    c,
                    "horn.down",
                    family.ids,
                    family.name,
                    chance(0.3) ? { transition: 4 } : undefined,
                );
                up(c + pick([8, 12, 16, 24]));
            } else if (r < 0.42) {
                // One section down, the rest trail
                const one = pick(family.sections);
                position(c, "horn.down", BIG_SECTIONS[one], one);
                position(
                    c,
                    "horn.trail",
                    family.ids.filter((id) => !BIG_SECTIONS[one].includes(id)),
                    `${family.name} but ${one}`,
                );
                up(c + pick([8, 16]));
            } else if (r < 0.56) {
                // Section after section
                const order = chance(0.4)
                    ? [...family.sections].reverse()
                    : family.sections;
                order.forEach((name, i) =>
                    position(c + i * 2, "horn.down", BIG_SECTIONS[name], name),
                );
                up(c + order.length * 2 + 8);
            } else if (r < 0.7) {
                // A few at a time down the line, evenly or not
                const size = pick([4, 8]);
                const groups = inGroups(family.ids, size, chance(0.4));
                const uneven = chance(0.3);
                groups.forEach((group, i) =>
                    position(
                        c + (uneven ? Math.floor(i * 1.5) : i),
                        "horn.down",
                        group,
                        `${family.name} ${i + 1}`,
                    ),
                );
                up(c + Math.ceil(groups.length * (uneven ? 1.5 : 1)) + 8);
            } else if (r < 0.8) {
                // Everyone but one or two
                const out = new Set([pick(family.ids), pick(family.ids)]);
                position(
                    c,
                    "horn.down",
                    family.ids.filter((id) => !out.has(id)),
                    `${family.name} but ${out.size}`,
                );
                up(c + 8);
            } else if (r < 0.92) {
                // A pop that ends, once or three times
                const who = chance(0.5)
                    ? family.ids
                    : BIG_SECTIONS[pick(family.sections)];
                const times = chance(0.3) ? 3 : 1;
                for (let n = 0; n < times; n++)
                    position(c + n * 2, "horn.down", who, family.name, {
                        length: 2,
                    });
                busy = c + 8;
            } else {
                // A pop down one section's line
                const who = BIG_SECTIONS[pick(family.sections)];
                inGroups(who, who.length > 16 ? 4 : 1, chance(0.4)).forEach(
                    (group, i) =>
                        position(c + i, "horn.trail", group, "Pop", {
                            length: 2,
                        }),
                );
                busy = c + 16;
            }
        }
    }

    // ---------------------------------------------------------------- battery: Position
    {
        const sections: SectionName[] = [
            "Snare",
            "Tenors",
            "Bass Drum",
            "Cymbals",
        ];
        let busy = 0;
        for (let p = 0; p < BIG_PAGES; p++) {
            const start = pageStart(p);
            if (start < busy || !chance(0.34 * heat(p))) continue;
            const c = start + pick([0, 4, 8]);
            const r = rnd();
            const home = (at: number) => {
                position(at, "battery.playing", BIG_BATTERY, "Battery");
                busy = at;
            };
            if (r < 0.3) {
                position(c, "battery.sticksIn", BIG_BATTERY, "Battery");
                home(c + 8);
            } else if (r < 0.45) {
                position(c, "battery.sticksDown", BIG_BATTERY, "Battery");
                home(c + 16);
            } else if (r < 0.58) {
                position(c, "battery.sticksIn", BIG_SECTIONS.Snare, "Snare");
                position(
                    c,
                    "battery.sticksDown",
                    BIG_BATTERY.filter(
                        (id) => !BIG_SECTIONS.Snare.includes(id),
                    ),
                    "Battery but Snare",
                );
                home(c + 8);
            } else if (r < 0.72) {
                // A visual, four times over
                for (let n = 0; n < 4; n++)
                    position(
                        c + n * 2,
                        "battery.sticksDown",
                        BIG_BATTERY,
                        "Battery",
                        {
                            length: 2,
                        },
                    );
                busy = c + 8;
            } else if (r < 0.84) {
                // Down the snare line
                const line = chance(0.4)
                    ? [...BIG_SECTIONS.Snare].reverse()
                    : BIG_SECTIONS.Snare;
                line.forEach((id, i) =>
                    position(c + i, "battery.sticksIn", [id], "Snare", {
                        length: 2,
                    }),
                );
                busy = c + 16;
            } else if (r < 0.92) {
                const out = new Set([pick(BIG_BATTERY), pick(BIG_BATTERY)]);
                position(
                    c,
                    "battery.sticksIn",
                    BIG_BATTERY.filter((id) => !out.has(id)),
                    `Battery but ${out.size}`,
                );
                home(c + 8);
            } else {
                sections.forEach((name, i) =>
                    position(
                        c + i * 2,
                        "battery.sticksDown",
                        BIG_SECTIONS[name],
                        name,
                    ),
                );
                home(c + 16);
            }
        }
    }

    // ------------------------------------------------------------------ guard: Position
    const movementOf = (p: number) =>
        BIG_MOVEMENTS.findIndex(([from, to]) => p >= from && p < to);
    /** Who holds what over page `p`, as the Equipment cues below set it */
    const guardGroups = (p: number) => {
        const flag = {
            name: "Flags",
            momentary: ["flag.dropSpin", "flag.toss1"],
            held: "flag.port",
            home: "flag.set",
        };
        const rifle = {
            name: "Rifles",
            momentary: ["rifle.dropSpin", "rifle.toss1", "rifle.toss2"],
            held: "rifle.present",
            home: "rifle.portArms",
        };
        if (movementOf(p) === 1)
            return [{ ...flag, name: "Color Guard", ids: BIG_GUARD }];
        const sabres = p >= 66 && p < 80;
        return [
            {
                ...flag,
                ids: sabres
                    ? BIG_FLAGS.filter((id) => !BIG_SABRES.includes(id))
                    : BIG_FLAGS,
            },
            { ...rifle, ids: BIG_RIFLES },
        ];
    };
    for (let p = 0; p < BIG_PAGES; p++) {
        // Nothing across a change of equipment: Position starts over there
        if (p === 35 || p === 65 || p === 79) continue;
        const h = heat(p);
        for (const group of guardGroups(p)) {
            const { ids, name, momentary } = group;
            const n = ids.length;
            const start = pageStart(p);
            const end = start + BIG_PAGE_COUNTS;
            if (chance(0.1)) {
                // What they hold: to port, half of them or all, and home again a page on
                const who = chance(0.3) ? ids.slice(0, Math.floor(n / 2)) : ids;
                position(start, group.held, who, name, { transition: 2 });
                position(end, group.home, who, name);
            }
            if (!chance(0.8 * h)) continue;
            let c = start;
            let times = 1 + Math.floor(rnd() * 3 * Math.min(1, h));
            if (chance(0.4)) c += 4;
            while (times-- > 0 && c < end - 3) {
                const r = rnd() / Math.min(1.2, h);
                const v = pick(momentary);
                const v2 =
                    momentary[(momentary.indexOf(v) + 1) % momentary.length]!;
                const left = end - c;
                const L = Math.min(pick([2, 4, 4]), left);
                if (r < 0.07 && left >= 8) {
                    // Everyone their own thing
                    const W = pick([8, left]);
                    for (const id of ids) {
                        let q = c;
                        while (q < c + W) {
                            const l = Math.min(pick([1, 2, 2]), c + W - q);
                            position(q, pick(momentary), [id], name, {
                                length: l,
                            });
                            q += l;
                        }
                    }
                    c += W;
                } else if (r < 0.22 && left >= 8) {
                    // A ripple: spread over the page, one a count, or a few at a time with rests
                    const l = pick([2, 4]);
                    const reverse = chance(0.4);
                    const line = reverse ? [...ids].reverse() : ids;
                    const how = rnd();
                    if (how < 0.4) {
                        const W = left - l;
                        const steps = new Map<number, number[]>();
                        line.forEach((id, i) => {
                            const at = c + Math.floor((i * W) / n);
                            steps.set(at, [...(steps.get(at) ?? []), id]);
                        });
                        for (const [at, who] of steps)
                            position(at, v, who, `${name} ripple`, {
                                length: l,
                            });
                    } else if (how < 0.7 && n + l <= left) {
                        line.forEach((id, i) =>
                            position(c + i, v, [id], `${name} ripple`, {
                                length: l,
                            }),
                        );
                    } else {
                        // Two counts, then two of rest
                        inGroups(
                            line,
                            Math.ceil(n / Math.floor(left / 4)),
                            false,
                        ).forEach((who, i) =>
                            position(c + i * 4, v, who, `${name} ripple`, {
                                length: 2,
                            }),
                        );
                    }
                    c = end;
                } else if (r < 0.34 && left >= 12) {
                    // A phrase passed along: three or four voices, lined up or overlapping
                    const voices = inGroups(
                        ids,
                        Math.ceil(n / pick([3, 4])),
                        chance(0.3),
                    );
                    const overlap = chance(0.35);
                    const step = overlap ? 4 : 2;
                    const phrase: [number, string][] = [
                        [0, v],
                        [step, v2],
                    ];
                    const offset = overlap ? 1 : 2;
                    // A third move after a rest, where the page has room for it
                    if (
                        chance(0.5) &&
                        (voices.length - 1) * offset + step * 3 + 2 <= left
                    )
                        phrase.push([step * 2 + 2, v]);
                    voices.forEach((who, i) => {
                        for (const [at, value] of phrase)
                            position(
                                c + i * offset + at,
                                value,
                                who,
                                `${name} canon`,
                                {
                                    length: step,
                                },
                            );
                    });
                    c = end;
                } else if (r < 0.5) {
                    // Two groups
                    const half = chance(0.6)
                        ? Math.floor(n / 2)
                        : Math.round(n / 3);
                    position(c, v, ids.slice(0, half), name, { length: L });
                    position(c, v2, ids.slice(half), name, { length: L });
                    c += L;
                } else if (r < 0.57) {
                    // All but one or two
                    const out = new Set([pick(ids), pick(ids)]);
                    position(
                        c,
                        v,
                        ids.filter((id) => !out.has(id)),
                        name,
                        {
                            length: L,
                        },
                    );
                    c += L;
                } else if (r < 0.7) {
                    // Again and again
                    const count = Math.min(
                        pick([3, 4, 4, 6]),
                        Math.floor(left / 2),
                    );
                    for (let k = 0; k < count; k++)
                        position(c + k * 2, v, ids, name, { length: 2 });
                    c += count * 2;
                } else {
                    position(c, v, ids, name, { length: L });
                    c += L;
                }
                if (chance(0.35)) c += 2;
            }
        }
    }

    // ---------------------------------------------------------------------- Equipment
    add("equipment", 0, "equipment.rifle", BIG_RIFLES, "Rifles");
    add("equipment", pageStart(36), "equipment.flag", BIG_RIFLES, "Rifles");
    add("equipment", pageStart(66), "equipment.rifle", BIG_RIFLES, "Rifles");
    add("equipment", pageStart(66), "equipment.sabre", BIG_SABRES, "Sabres");
    add("equipment", pageStart(80), "equipment.usual", BIG_SABRES, "Sabres");
    add("equipment", pageStart(50), "equipment.none", BIG_SOLOISTS, "Soloists");
    add(
        "equipment",
        pageStart(52),
        "equipment.usual",
        BIG_SOLOISTS,
        "Soloists",
    );
    const windSections: SectionName[] = [
        "Flute",
        "Clarinet",
        "Alto Sax",
        "Trumpet",
        "Mellophone",
        "Trombone",
        "Baritone",
        "Tuba",
    ];
    for (let n = 0; n < 16; n++) {
        // Horns set down for a visual, by section or by family
        const p = 5 + Math.floor(rnd() * 90);
        const byFamily = chance(0.25);
        const family = pick(windFamilies);
        const section = pick(windSections);
        add(
            "equipment",
            pageStart(p) + pick([0, 8]),
            "equipment.none",
            byFamily ? family.ids : BIG_SECTIONS[section],
            byFamily ? family.name : section,
            { length: 8 },
        );
    }
    for (const p of [24, 61, 88]) {
        // Cymbals down one after another, then the tenors
        BIG_SECTIONS.Cymbals.forEach((id, i) =>
            add(
                "equipment",
                pageStart(p) + i * 2,
                "equipment.none",
                [id],
                "Cymbals",
                {
                    length: 4,
                },
            ),
        );
        add(
            "equipment",
            pageStart(p) + 12,
            "equipment.none",
            BIG_SECTIONS.Tenors,
            "Tenors",
            {
                length: 4,
            },
        );
    }
    for (const id of BIG_BATTERY) {
        // One busy page: everyone sets down and picks up on their own counts
        let q = pageStart(64);
        while (q < pageStart(65)) {
            const l = pick([1, 2, 2]);
            if (chance(0.5))
                add("equipment", q, "equipment.none", [id], "Battery", {
                    length: l,
                });
            q += l;
        }
    }

    // ------------------------------------------------------------------------- Facing
    const families = [
        ...windFamilies,
        { name: "Battery", ids: BIG_BATTERY, sections: [] as SectionName[] },
        { name: "Color Guard", ids: BIG_GUARD, sections: [] as SectionName[] },
    ];
    for (const family of families) {
        let busy = 0;
        for (let p = 0; p < BIG_PAGES; p++) {
            const start = pageStart(p);
            if (start < busy || !chance(0.12 * heat(p))) continue;
            const c = start + pick([0, 8]);
            const r = rnd();
            const front = (at: number) => {
                add("facing", at, "facing.front", family.ids, family.name);
                busy = at;
            };
            if (r < 0.4) {
                add(
                    "facing",
                    c,
                    "facing.back",
                    family.ids,
                    family.name,
                    chance(0.5) ? { transition: 4 } : undefined,
                );
                front(c + pick([16, 32]));
            } else if (r < 0.65) {
                const half = Math.floor(family.ids.length / 2);
                add(
                    "facing",
                    c,
                    "facing.side1",
                    family.ids.slice(0, half),
                    family.name,
                );
                add(
                    "facing",
                    c,
                    "facing.side2",
                    family.ids.slice(half),
                    family.name,
                );
                front(c + 16);
            } else if (r < 0.9) {
                // A turn passed down the line
                const groups = inGroups(
                    family.ids,
                    Math.ceil(family.ids.length / 8),
                    chance(0.4),
                );
                groups.forEach((who, i) =>
                    add(
                        "facing",
                        c + i,
                        "facing.back",
                        who,
                        `${family.name} turn`,
                    ),
                );
                front(c + 16);
            } else {
                const out = new Set([pick(family.ids), pick(family.ids)]);
                add(
                    "facing",
                    c,
                    "facing.back",
                    family.ids.filter((id) => !out.has(id)),
                    family.name,
                );
                front(c + 16);
            }
        }
    }
    for (const [from] of BIG_MOVEMENTS.slice(1)) {
        // Everyone back to the front to start a movement
        add(
            "facing",
            pageStart(from),
            "facing.front",
            BIG_EVERYONE,
            "Everyone",
        );
    }
    for (const id of BIG_GUARD) {
        // One page of the guard turning every which way
        for (let q = pageStart(95); q < pageStart(95) + 8; q += 2)
            add(
                "facing",
                q,
                pick([
                    "facing.back",
                    "facing.side1",
                    "facing.side2",
                    "facing.front",
                ]),
                [id],
                "Guard",
            );
    }
    add("facing", pageStart(96), "facing.front", BIG_GUARD, "Color Guard");

    // ------------------------------------------------------------------------ Posture
    for (let n = 0; n < 14; n++) {
        const p = 4 + Math.floor(rnd() * 92);
        const family = pick(families);
        const who =
            family.sections.length > 0 && chance(0.6)
                ? BIG_SECTIONS[pick(family.sections)]
                : family.ids;
        add("posture", pageStart(p) + 4, "posture.kneel", who, family.name, {
            length: 8,
        });
    }
    for (const p of [33, 63, 97]) {
        // Kneels down the flag line, then up the rifle line
        BIG_FLAGS.forEach((id, i) =>
            add(
                "posture",
                pageStart(p) + Math.floor(i / 2),
                "posture.kneel",
                [id],
                "Flags",
                {
                    length: 4,
                },
            ),
        );
        [...BIG_RIFLES].reverse().forEach((id, i) =>
            add(
                "posture",
                pageStart(p + 1) + i,
                "posture.kneel",
                [id],
                "Rifles",
                {
                    length: 2,
                },
            ),
        );
    }
    add(
        "posture",
        pageStart(34) + 8,
        "posture.kneel",
        BIG_GUARD,
        "Color Guard",
    );
    add("posture", pageStart(36), "posture.neutral", BIG_GUARD, "Color Guard");

    // ------------------------------------------------------------------------ Visible
    add("visible", pageStart(30), "visible.off", BIG_GUARD, "Color Guard");
    add("visible", pageStart(36), "visible.on", BIG_GUARD, "Color Guard");
    add(
        "visible",
        pageStart(50),
        "visible.off",
        BIG_SECTIONS.Cymbals,
        "Cymbals",
    );
    add(
        "visible",
        pageStart(52),
        "visible.on",
        BIG_SECTIONS.Cymbals,
        "Cymbals",
    );
    add("visible", pageStart(65), "visible.off", BIG_RIFLES, "Rifles");
    add("visible", pageStart(66), "visible.on", BIG_RIFLES, "Rifles");
    add(
        "visible",
        pageStart(65),
        "visible.off",
        BIG_SECTIONS.Trumpet,
        "Trumpet",
    );
    // The trumpets come back on six at a time
    inGroups(BIG_SECTIONS.Trumpet, 6, false).forEach((who, i) =>
        add("visible", pageStart(66) + 4 + i * 2, "visible.on", who, "Trumpet"),
    );
    add("visible", pageStart(94), "visible.off", BIG_SOLOISTS, "Soloists");

    return cues;
}

let made: ShowData | null = null;

/** The big show as data: the same show every time */
export function bigShowData(): ShowData {
    made ??= {
        counts: BIG_COUNTS,
        marchers: SECTIONS.flatMap(([section, prefix]) =>
            BIG_SECTIONS[section].map((id, i) => ({
                id,
                section,
                prefix,
                order: i + 1,
            })),
        ),
        tags: TAGS,
        cues: makeCues(),
    };
    return made;
}

/** Where everyone stands on page `p`: a block by section, that sways from page to page */
function positions(p: number): SeedPosition[] {
    const across = 36;
    const sway = [0, 12, 24, 12][p % 4]!;
    return BIG_EVERYONE.map(
        (id, i): SeedPosition => [
            id,
            240 + (i % across) * 22 + sway,
            230 + Math.floor(i / across) * 34 + (p % 2) * 8,
        ],
    );
}

/** SQL for `test.use({ seedSql })`: the big show */
export function bigShowSeedSql(): string[] {
    const data = bigShowData();
    const pages = range(0, BIG_PAGES);
    return [
        ...seedShowSql({
            beats: BIG_COUNTS,
            measureStarts: range(0, BIG_COUNTS / 4).map((m) => 1 + m * 4),
            pageStarts: pages.map((p) => 1 + pageStart(p)),
            lastPageCounts: BIG_PAGE_COUNTS,
            marchers: [...data.marchers],
            positions: [positions(0), ...pages.map((p) => positions(p + 1))],
        }),
        ...showDataTagsSql(data),
        ...showDataCuesSql(data),
    ];
}
