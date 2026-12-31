// cspell:ignore colorguard euph euphs mellos perc anglais flugel glock crotales djembe conga congas colour picc clar asax tsax bsax ssax trbn
/**
 * Which OpenMarch section each of a drill's performers goes in, and what the guard starts with.
 * A source app rarely says outright, so performers are taken a label at a time (every `G…`) and
 * three clues are weighed: the section text, when it names a section at all (designers also type
 * each performer's own name there); what the label usually stands for; and what the file puts in
 * the group's hands. Where the clues disagree, or there are none, the import screens ask
 * (`CastMappingTable.tsx`). Pure: no database.
 *
 * - Section text OpenMarch knows decides for that performer, with its instrument
 *   (`drillInstruments.ts`).
 * - A guard label is the Color Guard whatever it holds: flags, rifles and sabres are Equipment
 *   cues, so one guard stays one section through its switches.
 * - Equipment nobody chose doesn't count. Some files leave the whole cast holding one default
 *   instrument; one held under several labels that stand for something else is that default. A
 *   flag, rifle or sabre is one only beside a guard label: without it, the cast may be a guard
 *   whose labels (A, B, C) only look like a band's, so those rows ask to be checked.
 * - A group the file never puts anything in the hands of has no equipment assigned, which isn't
 *   the same as being told to hold nothing: it gets its section's usual equipment, and a guard is
 *   asked what it starts with.
 */
import type {
    DrillInstrument,
    DrillPerformer,
    DrillPerformerChange,
    DrillShow,
} from "@openmarch/drill-interop";
import { SECTIONS } from "@/global/classes/Sections";
import { sectionCueCarry } from "@/view3d/core/marchers/hornChannel";
import {
    firstInstruments,
    sectionForInstrument,
    sectionOfInstrument,
} from "./drillInstruments";

/** What a guard can start with; each is an Equipment cue value */
export const GUARD_STARTS = ["flag", "rifle", "sabre", "none"] as const;
export type GuardStart = (typeof GUARD_STARTS)[number];

/** What the person chose for one label */
export interface CastPick {
    /** A section's name; unset keeps the suggestion */
    section?: string;
    /** Each performer keeps the section the file gives them, rather than one for the label */
    eachOwn?: boolean;
    /** What a guard the file gives no equipment starts with */
    start?: GuardStart;
}

/** Picks by group key ({@link CastGroup.key}) */
export type CastPicks = Readonly<Record<string, CastPick>>;

/** The performers who share a label's letters */
export interface CastGroup {
    /** The label's letters, upper case; `-` when the labels are bare numbers */
    key: string;
    performerIds: string[];
    /** The lowest-numbered performer's and the highest's labels, as the source writes them */
    labels: [first: string, last: string];
    /** The section all of them get without a pick; null when they differ or nothing says */
    suggested: string | null;
    /** The sections they get one by one, when those differ */
    varied: string[];
    /**
     * - `sure`: the clues agree
     * - `check`: they disagree, or the label could stand for more than one thing
     * - `ask`: nothing says, so a section has to be picked
     */
    confidence: "sure" | "check" | "ask";
    /** What the file first puts in their hands, most common first */
    holds: DrillInstrument[];
    /** Whether the file never puts anything in any of their hands */
    emptyHanded: boolean;
    /** How many of them the file names ({@link performerNames}) */
    named: number;
}

const COLOR_GUARD = SECTIONS.ColorGuard.name;
const OTHER = SECTIONS.Other.name;

/** What a label's letters stand for, where designers agree */
const LABEL_SECTION: Readonly<Record<string, string>> = {
    PC: SECTIONS.Piccolo.name,
    PIC: SECTIONS.Piccolo.name,
    F: SECTIONS.Flute.name,
    FLT: SECTIONS.Flute.name,
    C: SECTIONS.Clarinet.name,
    CL: SECTIONS.Clarinet.name,
    BC: SECTIONS.BassClarinet.name,
    SS: SECTIONS.SopranoSax.name,
    A: SECTIONS.AltoSax.name,
    AS: SECTIONS.AltoSax.name,
    TS: SECTIONS.TenorSax.name,
    BS: SECTIONS.BariSax.name,
    T: SECTIONS.Trumpet.name,
    TPT: SECTIONS.Trumpet.name,
    M: SECTIONS.Mellophone.name,
    MEL: SECTIONS.Mellophone.name,
    B: SECTIONS.Baritone.name,
    BAR: SECTIONS.Baritone.name,
    E: SECTIONS.Euphonium.name,
    EU: SECTIONS.Euphonium.name,
    U: SECTIONS.Tuba.name,
    TU: SECTIONS.Tuba.name,
    S: SECTIONS.Snare.name,
    SN: SECTIONS.Snare.name,
    Q: SECTIONS.Tenors.name,
    TD: SECTIONS.Tenors.name,
    BD: SECTIONS.BassDrum.name,
    CY: SECTIONS.Cymbals.name,
    CYM: SECTIONS.Cymbals.name,
    G: COLOR_GUARD,
    CG: COLOR_GUARD,
    GD: COLOR_GUARD,
    FL: SECTIONS.Flag.name,
    DM: SECTIONS.DrumMajor.name,
};

/** What a label probably stands for; asked about either way */
const LABEL_GUESS: Readonly<Record<string, string>> = {
    TB: SECTIONS.Trombone.name,
    // piccolo or percussion
    P: SECTIONS.Piccolo.name,
    R: SECTIONS.Rifle.name,
    D: SECTIONS.BassDrum.name,
};

const SECTION_BY_LOWER: ReadonlyMap<string, string> = new Map(
    Object.values(SECTIONS).map((s) => [s.name.toLowerCase(), s.name]),
);

/** The OpenMarch section a source's section text names; "Other" when it names none */
export function sectionFor(text: string | undefined): string {
    if (!text) return OTHER;
    const known = SECTION_BY_LOWER.get(text.trim().toLowerCase());
    if (known) return known;
    // A whole word ("Colorguard" is one too): the text can be a person's name, as Vanguard
    return /(?<!\p{L})(?:color|colour|winter|aux)?guards?(?!\p{L})/iu.test(text)
        ? COLOR_GUARD
        : OTHER;
}

/** Words that say what someone does rather than who they are; a text of only these is no name */
const ROLE_WORDS: ReadonlySet<string> = new Set(
    [
        ...Object.values(SECTIONS).map((s) => s.name),
        "alto bari tenor soprano sax saxophone woodwind woodwinds horn horns french brass lead",
        "trombones bone bones tubas sousaphone sousaphones euph euphs mello mellos low high",
        "drum drums drumline battery percussion perc quad quads tenors snares basses bass cymbal",
        "front ensemble pit keyboard marimba vibraphone vibes xylophone synth rack auxiliary aux",
        "guard colorguard weapon weapons flags rifles sabre sabres saber sabers dance dancer dancers",
        "solo soloist captain leader major majors marcher performer player member prop props alternate",
        "band winds wind line section hole open tba unknown none",
        // instruments OpenMarch has no section for
        "oboe english cor anglais bassoon contrabassoon cornet flugelhorn flugel contra contrabass",
        "bugle recorder bells chimes glock gong crotales keyboards piano guitar violin viola cello",
        "strings harp djembe conga congas bongos woodblock triangle shaker tambourine",
        // how designers shorten them ("Mel" and "Cy" are left out: they are people's names too)
        "pic picc pc flt fl cl clar clr bcl asax tsax bsax ssax as ts bs ss tpt trp mello mellos bari",
        "euph eup eu tb tbn trb trbn tba tu sn snr td bd cym cg gd dm",
    ]
        .join(" ")
        .toLowerCase()
        .split(/\s+/),
);

/** Whether `word` (lower case) says a role, on its own or as a plural */
const isRoleWord = (word: string) =>
    ROLE_WORDS.has(word) ||
    (word.endsWith("s") && ROLE_WORDS.has(word.slice(0, -1)));

/** Given to more performers than this, a text names a group; two people can share a name */
const NAMESAKES = 2;

/**
 * Each performer's own name, by id, for those the file names. A `.drl` keeps names apart. A
 * `.3dz` has one text per performer, meant for the instrument, and designers type names there: it
 * is taken for a name when it names no section, isn't made of role words, has no number in it and
 * isn't shared by a group.
 */
export function performerNames(show: DrillShow): ReadonlyMap<string, string> {
    const textOf = (p: DrillPerformer) =>
        p.section?.trim().replace(/\s+/g, " ") ?? "";
    const uses = new Map<string, number>();
    for (const p of show.performers)
        uses.set(textOf(p), (uses.get(textOf(p)) ?? 0) + 1);
    const isName = (text: string) =>
        /\p{L}/u.test(text) &&
        !/\d/.test(text) &&
        sectionFor(text) === OTHER &&
        uses.get(text)! <= NAMESAKES &&
        !text
            .toLowerCase()
            .split(/[^\p{L}]+/u)
            .every((word) => word === "" || isRoleWord(word));
    const names = new Map<string, string>();
    for (const p of show.performers) {
        const text = textOf(p);
        const name =
            p.name?.trim() ||
            (!show.namesKeptApart && isName(text) ? text : undefined);
        if (name) names.set(p.id, name);
    }
    return names;
}

/** Held under this many labels that stand for another section, an instrument is a file's default */
const DEFAULT_LABELS = 3;

/** The instrument a file leaves everyone holding unless told otherwise, if it has one */
function defaultInstruments(
    groups: ReadonlyMap<string, DrillPerformer[]>,
    first: ReadonlyMap<string, DrillInstrument>,
): Set<DrillInstrument> {
    const guarded = [...groups.keys()].some(
        (key) => LABEL_SECTION[key] === COLOR_GUARD,
    );
    const strangers = new Map<DrillInstrument, number>();
    for (const [key, members] of groups) {
        const labeled = LABEL_SECTION[key];
        if (!labeled) continue;
        const held = new Set(members.flatMap((p) => first.get(p.id) ?? []));
        for (const instrument of held)
            if (
                (guarded || !inGuard(sectionForInstrument(instrument))) &&
                sectionCueCarry(sectionForInstrument(instrument)) !==
                    sectionCueCarry(labeled)
            )
                strangers.set(instrument, (strangers.get(instrument) ?? 0) + 1);
    }
    return new Set(
        [...strangers]
            .filter(([, labels]) => labels >= DEFAULT_LABELS)
            .map(([instrument]) => instrument),
    );
}

/** The distinct values, most common first */
function byCount<V>(values: readonly V[]): V[] {
    const counts = new Map<V, number>();
    for (const v of values) counts.set(v, (counts.get(v) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).map(([v]) => v);
}

const inGuard = (section: string) =>
    Object.values(SECTIONS).find((s) => s.name === section)?.family.name ===
    "Guard";

/** A group's section by its label against what its members (none named in the source) hold */
function weigh(
    key: string,
    held: readonly (DrillInstrument | undefined)[],
): Pick<CastGroup, "suggested" | "confidence"> {
    const sections = byCount(
        held.flatMap((i) => (i ? [sectionForInstrument(i)] : [])),
    );
    const labeled = LABEL_SECTION[key];
    if (labeled === COLOR_GUARD)
        return {
            suggested: COLOR_GUARD,
            confidence: sections.every(inGuard) ? "sure" : "check",
        };
    if (labeled) {
        // No source instrument is a euphonium or a soprano sax, so one of its kind is agreement
        const named = Object.values(SECTION_OF_LABELED).includes(labeled);
        const agrees =
            sections.length === 0 ||
            sections[0] === labeled ||
            (!named &&
                sectionCueCarry(sections[0]!) === sectionCueCarry(labeled));
        return {
            suggested: labeled,
            confidence: agrees ? "sure" : "check",
        };
    }
    const everyone = held.every((i) => i !== undefined);
    if (sections.length === 1)
        return {
            suggested: sections[0]!,
            confidence: everyone && !LABEL_GUESS[key] ? "sure" : "check",
        };
    if (sections.length > 1) return { suggested: null, confidence: "check" };
    const guess = LABEL_GUESS[key];
    return guess
        ? { suggested: guess, confidence: "check" }
        : { suggested: null, confidence: "ask" };
}

/** Every section an instrument of the source's draws as */
const SECTION_OF_LABELED: Readonly<Record<string, string>> = Object.fromEntries(
    (
        [
            "piccolo",
            "flute",
            "clarinet",
            "bass clarinet",
            "alto sax",
            "tenor sax",
            "bari sax",
            "trumpet",
            "mellophone",
            "baritone",
            "trombone",
            "tuba",
            "snare",
            "tenors",
            "bass drum",
            "cymbals",
            "flag",
            "rifle",
        ] satisfies DrillInstrument[]
    ).map((i) => [i, sectionForInstrument(i)]),
);

/**
 * The section of a performer whose text names `named`, holding `instrument`: the Color Guard keeps
 * its flags, rifles and sabres, as one a label names does.
 */
const sectionOfNamed = (
    named: string,
    instrument: DrillInstrument | undefined,
) =>
    named === COLOR_GUARD &&
    instrument &&
    inGuard(sectionForInstrument(instrument))
        ? named
        : sectionOfInstrument(named, instrument);

interface Analysis {
    groups: CastGroup[];
    /** Performer id -> the section they get without a pick */
    sectionOf: Map<string, string>;
    /** Performer id -> their name, for those the file names */
    nameOf: ReadonlyMap<string, string>;
    /** Everyone in a group the file never puts anything in the hands of */
    emptyHanded: ReadonlySet<string>;
    /** What the file leaves everyone holding ({@link defaultInstruments}) */
    defaults: ReadonlySet<DrillInstrument>;
}

/**
 * Weighs the whole cast. With `only`, the groups returned are of those performers alone (a label
 * with none of them has no group), though every performer still counts as a clue.
 */
function analyze(show: DrillShow, only?: ReadonlySet<string>): Analysis {
    const members = new Map<string, DrillPerformer[]>();
    for (const p of show.performers) {
        const key = p.drill_prefix.toUpperCase() || "-";
        const group = members.get(key);
        if (group) group.push(p);
        else members.set(key, [p]);
    }
    const nameOf = performerNames(show);
    const first = firstInstruments(show);
    const defaults = defaultInstruments(members, first);
    const held = new Set<string>();
    for (const c of show.changes ?? [])
        if (
            c.kind === "equipment" &&
            c.carry !== "none" &&
            // The file's default is in everyone's hands: it isn't theirs
            !(c.instrument && defaults.has(c.instrument))
        )
            held.add(c.performerId);
    const emptyHanded = new Set<string>();

    const sectionOf = new Map<string, string>();
    const groups = [...members].flatMap(([key, performers]): CastGroup[] => {
        const trusted = (p: DrillPerformer) => {
            const instrument = first.get(p.id);
            return instrument && defaults.has(instrument)
                ? undefined
                : instrument;
        };
        const unnamed = performers.filter(
            (p) => sectionFor(p.section) === OTHER,
        );
        const { suggested, confidence } =
            unnamed.length > 0
                ? weigh(key, unnamed.map(trusted))
                : { suggested: null, confidence: "sure" as const };
        for (const p of performers) {
            const named = sectionFor(p.section);
            sectionOf.set(
                p.id,
                named === OTHER
                    ? (suggested ?? sectionOfInstrument(OTHER, trusted(p)))
                    : sectionOfNamed(named, trusted(p)),
            );
        }
        const handsEmpty = !performers.some((p) => held.has(p.id));
        if (handsEmpty) for (const p of performers) emptyHanded.add(p.id);
        const shown = only
            ? performers.filter((p) => only.has(p.id))
            : performers;
        if (shown.length === 0) return [];
        const inOrder = [...shown].sort(
            (a, b) => a.drill_order - b.drill_order,
        );
        const sections = byCount(shown.map((p) => sectionOf.get(p.id)!));
        const one = sections.length === 1 && sections[0] !== OTHER;
        return [
            {
                key,
                performerIds: shown.map((p) => p.id),
                labels: [inOrder[0]!.label, inOrder.at(-1)!.label],
                suggested: one ? sections[0]! : null,
                varied: sections.length > 1 ? sections : [],
                // What the label leaves open is no question for those whose own text says
                confidence: shown.every((p) => sectionFor(p.section) !== OTHER)
                    ? "sure"
                    : confidence,
                holds: byCount(shown.flatMap((p) => trusted(p) ?? [])),
                emptyHanded: handsEmpty,
                named: shown.filter((p) => nameOf.has(p.id)).length,
            },
        ];
    });
    return { groups, sectionOf, nameOf, emptyHanded, defaults };
}

/**
 * The drill's performers by label, with the section each label gets and how sure that is; only
 * those in `only`, when given (the performers a drill adds to a show that has the others).
 */
export function castGroups(
    show: DrillShow,
    only?: ReadonlySet<string>,
): CastGroup[] {
    return analyze(show, only).groups;
}

/** Whether `group` still needs a section picked */
export const needsSection = (group: CastGroup, pick: CastPick | undefined) =>
    group.confidence === "ask" && !pick?.section && !pick?.eachOwn;

/** Whether `group` is a guard the file gives no equipment, so it's asked what it starts with */
export const asksStart = (group: CastGroup, pick: CastPick | undefined) =>
    group.emptyHanded && (pick?.section ?? group.suggested) === COLOR_GUARD;

/** Whether nothing is left to pick for `groups` */
export const castIsSettled = (groups: readonly CastGroup[], picks: CastPicks) =>
    groups.every((g) => {
        const pick = picks[g.key];
        return !needsSection(g, pick) && !(asksStart(g, pick) && !pick?.start);
    });

export interface ResolvedCast {
    /** Performer id -> section name */
    sectionOf: ReadonlyMap<string, string>;
    /** Performer id -> their name, for those the file names */
    nameOf: ReadonlyMap<string, string>;
    /** The show's changes with the starting equipment the cast was settled on */
    changes: DrillPerformerChange[] | undefined;
}

/**
 * Each performer's section and the changes to import, with `picks` in place of the suggestions.
 * Starting equipment goes where it says nothing: a group that never holds anything loses its
 * "nothing" (its section's usual equipment is drawn, or the start picked for it), and a horn, a
 * drum or the file's default instrument left in the hands of a section that carries something else
 * is dropped. A picked start replaces whatever the file starts them with. Picks reach only the
 * performers in `only`, when given: a drill added to a show leaves the marchers it already has as
 * they are.
 */
export function resolveCast(
    show: DrillShow,
    picks: CastPicks = {},
    only?: ReadonlySet<string>,
): ResolvedCast {
    const { groups, sectionOf, nameOf, emptyHanded, defaults } = analyze(
        show,
        only,
    );
    const starts: DrillPerformerChange[] = [];
    const started = new Set<string>();
    for (const group of groups) {
        const pick = picks[group.key];
        for (const id of group.performerIds) {
            if (pick?.section) sectionOf.set(id, pick.section);
            if (asksStart(group, pick) && pick?.start) {
                started.add(id);
                starts.push({
                    kind: "equipment",
                    performerId: id,
                    count: 0,
                    carry: pick.start,
                    source: "picked",
                });
            }
        }
    }
    const meant = (change: DrillPerformerChange) => {
        if (change.kind !== "equipment" || change.count !== 0) return true;
        if (started.has(change.performerId)) return false;
        const section = sectionOf.get(change.performerId);
        if (section === undefined) return true;
        if (change.carry === "none")
            return !emptyHanded.has(change.performerId);
        const leftOver =
            change.carry === "winds" ||
            change.carry === "battery" ||
            (change.instrument !== undefined &&
                defaults.has(change.instrument));
        return !leftOver || change.carry === sectionCueCarry(section);
    };
    const changes = show.changes?.filter(meant);
    return {
        sectionOf,
        nameOf,
        changes: starts.length > 0 ? [...starts, ...(changes ?? [])] : changes,
    };
}
