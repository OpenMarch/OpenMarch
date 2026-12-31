/**
 * The built-in cue library: metadata only (ADR 0015 D-3). The animation data
 * lives with the 3D View.
 */
import type {
    CueEquipment,
    EquipmentFamily,
    CueSettingField,
    CueType,
    CueValue,
    PerformerCarry,
} from "./types";
import { lasting, position } from "./library/define";
import { values as flagValues } from "./library/guardFlag";
import { values as rifleValues } from "./library/guardRifle";
import { values as sabreValues } from "./library/guardSabre";
import { values as swingValues } from "./library/guardSwing";

export { TOSS_TURNS, cueSettingNumber } from "./library/define";

const choice = (
    key: string,
    options: readonly string[],
    fallback = options[0]!,
): CueSettingField => ({ key, kind: "choice", options, default: fallback });

const number = (key: string, fallback = 0): CueSettingField => ({
    key,
    kind: "number",
    default: fallback,
});

/** The dance positions of the feet. */
const DANCE_POSITIONS = ["1", "2", "3", "4", "5", "6"];
/** Which foot a lunge goes onto, or a kneel has in front: the one on the side it goes to, unless the cue says. */
const LEADING_FOOT = choice("foot", ["auto", "left", "right"]);

/** Every carry: values that fit any performer. */
export const ALL_CARRIES: readonly PerformerCarry[] = [
    "winds",
    "battery",
    "flag",
    "swing",
    "rifle",
    "sabre",
    "none",
];
/** Guard equipment: a Position value for one fits only performers holding it. */
export const GUARD_CARRIES: readonly PerformerCarry[] = [
    "flag",
    "swing",
    "rifle",
    "sabre",
];
/**
 * A Facing value: lasting only, and instant (a snap) unless its cue gives a transition (fork
 * #993). Its turn leads into the cue's count, as every transition does (`transitionSegment`).
 */
const facing = (
    id: string,
    name: string,
    label: string,
    extra: Partial<CueValue> = {},
): CueValue =>
    lasting(`facing.${id}`, "facing", name, label, ALL_CARRIES, {
        locked: true,
        defaultTransition: 1,
        ...extra,
    });

/** The Equipment catalog's families, in the order menus list them. */
export const EQUIPMENT_FAMILIES: readonly EquipmentFamily[] = [
    "guard",
    "brass",
    "woodwinds",
    "drums",
];

/** An Equipment value that isn't a catalog item: Nothing, and the fallbacks below. */
const equipment = (
    key: string,
    holds: PerformerCarry | undefined,
    name: string,
    label: string,
): CueValue =>
    lasting(`equipment.${key}`, "equipment", name, label, ALL_CARRIES, {
        ...(holds ? { holds } : {}),
    });

/** A catalog item: a real piece of equipment any performer can hold, in its family. */
const item = (
    key: string,
    family: EquipmentFamily,
    holds: PerformerCarry,
    name: string,
): CueValue =>
    lasting(`equipment.${key}`, "equipment", name, name, ALL_CARRIES, {
        holds,
        family,
    });

/**
 * The Equipment catalog (ADR 0015 D-6; fork #992): every item a performer can
 * be given, by family. Each lines up with a 3D View model.
 */
const EQUIPMENT_CATALOG_VALUES: readonly CueValue[] = [
    item("flag", "guard", "flag", "Flag"),
    item("swingFlag", "guard", "swing", "Swing flag"),
    item("doubleSwingFlag", "guard", "swing", "Double swing flags"),
    item("rifle", "guard", "rifle", "Rifle"),
    item("sabre", "guard", "sabre", "Sabre"),
    item("trumpet", "brass", "winds", "Trumpet"),
    item("mellophone", "brass", "winds", "Mellophone"),
    item("baritone", "brass", "winds", "Baritone"),
    item("euphonium", "brass", "winds", "Euphonium"),
    item("trombone", "brass", "winds", "Trombone"),
    item("bassTrombone", "brass", "winds", "Bass trombone"),
    item("tuba", "brass", "winds", "Tuba"),
    item("sousaphone", "brass", "winds", "Sousaphone"),
    item("piccolo", "woodwinds", "winds", "Piccolo"),
    item("flute", "woodwinds", "winds", "Flute"),
    item("clarinet", "woodwinds", "winds", "Clarinet"),
    item("bassClarinet", "woodwinds", "winds", "Bass clarinet"),
    item("sopranoSax", "woodwinds", "winds", "Soprano sax"),
    item("altoSax", "woodwinds", "winds", "Alto sax"),
    item("tenorSax", "woodwinds", "winds", "Tenor sax"),
    item("bariSax", "woodwinds", "winds", "Bari sax"),
    item("snare", "drums", "battery", "Snare"),
    item("tenors", "drums", "battery", "Tenors"),
    item("bassDrum", "drums", "battery", "Bass drum"),
    item("cymbals", "drums", "battery", "Cymbals"),
];

/**
 * "Their own instrument": the performer's section default, whatever it is.
 * Compile resolves it to that default, so it never shows as itself.
 */
export const EQUIPMENT_USUAL = "builtin:equipment.usual";
/** Holding nothing. */
export const EQUIPMENT_NONE = "builtin:equipment.none";

/** The catalog's items, in family order; `family` narrows it to one family. */
export function equipmentCatalog(
    family?: EquipmentFamily,
): readonly CueValue[] {
    return family
        ? EQUIPMENT_CATALOG_VALUES.filter((v) => v.family === family)
        : EQUIPMENT_CATALOG_VALUES;
}

export const CUE_LIBRARY: readonly CueValue[] = [
    ...EQUIPMENT_CATALOG_VALUES,
    equipment("none", "none", "Nothing", "None"),
    equipment("usual", undefined, "Their own instrument", "Own"),
    // What a performer of a section without catalog equipment holds by
    // default (`defaultCueValue`); not in the catalog, so never set by hand
    equipment("winds", "winds", "Horn", "Horn"),
    equipment("battery", "battery", "Drum", "Drum"),
    position("horn.up", "Horns up", "HU", ["winds"], {
        settings: [choice("angle", ["box", "plus10"])],
    }),
    position("horn.down", "Horns down", "HD", ["winds"]),
    position("horn.trail", "Trail", "Trail", ["winds"]),
    position("battery.playing", "Playing", "Play", ["battery"]),
    position("battery.sticksIn", "Sticks in", "In", ["battery"]),
    position("battery.sticksDown", "Sticks down", "Down", ["battery"]),
    ...flagValues,
    ...rifleValues,
    ...sabreValues,
    ...swingValues,
    lasting("silk.plain", "silk", "Plain silk", "Plain", ["flag", "swing"]),
    lasting("look.band", "look", "Band look", "Band", ALL_CARRIES),
    lasting("look.guard", "look", "Guard look", "Guard", ALL_CARRIES),
    facing("front", "Front", "Front"),
    facing("back", "Back", "Back"),
    facing("side1", "Side 1", "S1"),
    facing("side2", "Side 2", "S2"),
    facing("turnLeft", "Turn left 45°", "L45"),
    facing("turnRight", "Turn right 45°", "R45"),
    facing("travel", "Direction of travel", "Travel"),
    facing("angle", "Angle", "Angle", { settings: [number("degrees")] }),
    facing("point", "Toward a point", "Point", {
        settings: [number("x"), number("y")],
    }),
    // Lower body, as the type is shown; its id came first and shows keep it
    lasting("posture.neutral", "posture", "Standing", "Stand", ALL_CARRIES, {
        defaultTransition: 2,
    }),
    // a dance position of the feet; `foot` is the one in front, in 3 to 5
    lasting(
        "posture.position",
        "posture",
        "Dance position",
        "Pos",
        ALL_CARRIES,
        {
            defaultTransition: 2,
            standingOnly: true,
            settings: [
                choice("position", DANCE_POSITIONS),
                choice("foot", ["left", "right"]),
            ],
        },
    ),
    // in a dance position, or as they stand
    lasting("posture.plie", "posture", "Plié", "Plié", ALL_CARRIES, {
        defaultTransition: 2,
        standingOnly: true,
        settings: [
            choice("position", ["standing", ...DANCE_POSITIONS]),
            choice("depth", ["demi", "grand"]),
            choice("foot", ["left", "right"]),
        ],
    }),
    // `direction`: the way the front foot goes, degrees from the way they face (90 to their left)
    lasting("posture.kneel", "posture", "Kneel", "Kneel", ALL_CARRIES, {
        defaultTransition: 3,
        standingOnly: true,
        settings: [number("direction"), LEADING_FOOT],
    }),
    lasting("posture.lunge", "posture", "Lunge", "Lunge", ALL_CARRIES, {
        defaultTransition: 2,
        standingOnly: true,
        settings: [number("direction", 90), LEADING_FOOT],
    }),
    // a lunge with the head, the back and the straight leg in one line to the ground
    lasting("posture.barLunge", "posture", "Bar lunge", "Bar", ALL_CARRIES, {
        defaultTransition: 3,
        standingOnly: true,
        settings: [number("direction", 90), LEADING_FOOT],
    }),
    // `foot`: the working leg; outward goes front to back, inward back to front
    lasting(
        "posture.rondDeJambe",
        "posture",
        "Rond de jambe",
        "Rond",
        ALL_CARRIES,
        {
            natural: "momentary",
            locked: true,
            defaultLength: 4,
            standingOnly: true,
            settings: [
                choice("way", ["outward", "inward"]),
                choice("height", ["ground", "air"]),
                choice("foot", ["left", "right"]),
            ],
        },
    ),
    // Visible (fork #1245): on or off the field from a count, at once
    lasting("visible.on", "visible", "Visible", "Visible", ALL_CARRIES),
    lasting("visible.off", "visible", "Hidden", "Hidden", ALL_CARRIES),
];

/** The Visible value that takes a marcher or prop off the field. */
export const VISIBLE_OFF = "builtin:visible.off";
/** The Visible value that puts a marcher or prop on the field, everyone's default. */
export const VISIBLE_ON = "builtin:visible.on";

/**
 * Built-in ids a show may have stored that the library has since renamed,
 * to the id each is now. Looking a value up goes through this, so compile
 * and every reader of its segments see the new id; no picker offers an
 * old one, since `CUE_LIBRARY` doesn't list it. Never remove an entry:
 * shows keep the ids they stored.
 */
export const CUE_VALUE_ALIASES: Readonly<Record<string, string>> = {
    // modern color guard names, not military ones (owner, 2026-12-12)
    "builtin:rifle.portArms": "builtin:rifle.rightFlat",
    "builtin:rifle.present": "builtin:rifle.vertical",
    // one toss per weapon, thrown by its number (owner, 2026-12-12)
    "builtin:rifle.toss1": "builtin:rifle.toss",
    "builtin:rifle.toss2": "builtin:rifle.toss",
    "builtin:sabre.toss1": "builtin:sabre.toss",
    // the flag's modern names: carry is the default "set" was, and "port" is right shoulder (2026-12-12)
    "builtin:flag.set": "builtin:flag.carry",
    "builtin:flag.port": "builtin:flag.rightShoulder",
    "builtin:flag.toss1": "builtin:flag.toss",
    // the sabre's resting position by its modern name
    "builtin:sabre.set": "builtin:sabre.rightFlat",
};

/**
 * What an old id meant that its new value says with a setting: the
 * settings' defaults for a cue stored under that id. The double toss is
 * the toss as a 2. A cue's own settings still win.
 */
export const CUE_ALIAS_SETTINGS: Readonly<
    Record<string, Readonly<Record<string, string | number>>>
> = {
    "builtin:rifle.toss2": { turns: 2 },
};

/** The id a stored value id names today: its alias's, or itself. */
export function currentCueValueId(id: string): string {
    return Object.hasOwn(CUE_VALUE_ALIASES, id) ? CUE_VALUE_ALIASES[id]! : id;
}

const BY_ID = new Map(CUE_LIBRARY.map((v) => [v.id, v]));

/** `value` with the settings' defaults an old id stood for. */
function withDefaults(
    value: CueValue,
    defaults: Readonly<Record<string, string | number>>,
): CueValue {
    return {
        ...value,
        settings: (value.settings ?? []).map((field) =>
            Object.hasOwn(defaults, field.key)
                ? ({ ...field, default: defaults[field.key] } as typeof field)
                : field,
        ),
    };
}

/** The values old ids give, each with the defaults that id stood for (`CUE_ALIAS_SETTINGS`). */
const BY_OLD_ID = new Map(
    Object.entries(CUE_ALIAS_SETTINGS).flatMap(([old, defaults]) => {
        const value = BY_ID.get(currentCueValueId(old));
        return value ? [[old, withDefaults(value, defaults)] as const] : [];
    }),
);

/**
 * A built-in value by its id, or by an old id it was renamed from. An old
 * id that meant a setting's value (`CUE_ALIAS_SETTINGS`) gives the value
 * with that as the setting's default, under its new id.
 */
export function cueLibraryValue(id: string): CueValue | undefined {
    return BY_OLD_ID.get(id) ?? BY_ID.get(currentCueValueId(id));
}

/** Looks a cue value up in the built-in library or the values the show adds. */
export type CueValueLookup = (id: string) => CueValue | undefined;

/** A piece of equipment as an Equipment value. */
export function equipmentValue(item: CueEquipment): CueValue {
    return {
        id: item.id,
        type: "equipment",
        name: item.name,
        label: item.label ?? item.name,
        fits: ALL_CARRIES,
        holds: item.holds,
    };
}

/**
 * A lookup over the built-ins plus the values the show adds. A built-in wins
 * over an added value of the same id, and of two added values the first. A
 * renamed built-in's old id gives the value under its new id
 * (`CUE_VALUE_ALIASES`).
 */
export function cueValueLookup(
    added: readonly CueValue[] = [],
): CueValueLookup {
    const shown = new Map<string, CueValue>();
    for (const value of added)
        if (!shown.has(value.id)) shown.set(value.id, value);
    return (id) => cueLibraryValue(id) ?? shown.get(id);
}

/** A value's settings: its defaults, overridden by the cue's own. */
export function cueSettings(
    value: CueValue | undefined,
    own: Readonly<Record<string, unknown>> = {},
): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const field of value?.settings ?? []) out[field.key] = field.default;
    return { ...out, ...own };
}

const DEFAULT_POSITION: Record<PerformerCarry, string | null> = {
    winds: "builtin:horn.up",
    battery: "builtin:battery.playing",
    flag: "builtin:flag.carry",
    swing: "builtin:swing.down45",
    rifle: "builtin:rifle.rightFlat",
    sabre: "builtin:sabre.rightFlat",
    none: null,
};

/**
 * The built-in default, never stored, of a cue type for what a performer
 * holds. Compile refines Equipment (the section's usual equipment) and Look
 * (the guard default) from its input.
 */
export function defaultCueValue(
    type: CueType,
    holds: PerformerCarry,
): string | null {
    switch (type) {
        case "equipment":
            if (holds === "swing") return "builtin:equipment.swingFlag";
            return `builtin:equipment.${holds}`;
        case "position":
            return DEFAULT_POSITION[holds];
        case "silk":
            return "builtin:silk.plain";
        case "look":
            return "builtin:look.band";
        case "facing":
            return "builtin:facing.front";
        case "posture":
            return "builtin:posture.neutral";
        case "visible":
            return VISIBLE_ON;
    }
}
