/**
 * Reads a `.drl` drill document (a text archive, see {@link TextArchive}) into
 * a raw typed tree that mirrors the file. `drlShow.ts` turns that tree into the
 * vendor-neutral {@link DrillShow}. Layout notes, class by class, are in
 * `FORMAT-DRL.md`.
 *
 * Every class below is read at the point the writer first serializes it, so the
 * archive's class ids line up (0 Document … 61 PathForm in the files seen so
 * far). Field names are ours; fields marked "unknown" are read only to keep the
 * cursor in step.
 */
import {
    TextArchive,
    TextArchiveError,
    decodeArchiveBytes,
} from "./textArchive";

/** A position in document units (1 unit = 10 ft; +x toward side 2, +y toward the back). */
export type DrlXY = { x: number; y: number };

/** One node of a move's path: where the walker is at time fraction `t` (0–1) of the leg. */
export type DrlPathNode = { kind: "node"; at: DrlXY; t: number };
/** How the path gets from one node to the next: a straight leg, or a cubic with two handles. */
export type DrlPathLink =
    | { kind: "line" }
    | { kind: "cubic"; c1: DrlXY; c2: DrlXY };
export type DrlPathItem = DrlPathNode | DrlPathLink;

/** One leg of a performer's move out of a set: a path walked over `counts` counts. */
export interface DrlLeg {
    /** Whether the writer generated the path (a plain straight move) rather than it being drawn. */
    generated: boolean;
    /** Nodes and links, alternating, starting and ending with a node. */
    items: DrlPathItem[];
    /** The set's subset index the leg starts at. */
    startSubset: number;
    /** Counts the leg takes. */
    counts: number;
    /** Where the leg ends, as a fraction of the whole set's move (0–1]. */
    endFraction: number;
}

/** A change the performer makes during a move (facing, body angle, animation, equipment, look). */
export interface DrlChange {
    kind: string;
    /** Counts into the move when it happens. */
    atCount: number;
    value?: string | number;
    /** An upper-body angle measured from the direction of travel rather than the field */
    relativeToTravel?: boolean;
}

/** A performer's state at one set and its move to the next. */
export interface DrlKeyframe {
    /** Equipment id in effect (an id from the source tool's equipment catalog). */
    equipment: number;
    /** Move style name, e.g. "Set" or "Spin". */
    moveStyle: string;
    /** Display color name for the performer at this set. */
    colorName: string;
    /** Position at the set. */
    position: DrlXY;
    /** Forms (shapes) the performer belongs to at this set, by form name. */
    forms: { name: string; facing: DrlXY; spacing: number }[];
    /** Uniform name. */
    uniform: string;
    changes: DrlChange[];
    legs: DrlLeg[];
}

/** A prop: a box the source tool draws on the field. */
export interface DrlProp {
    /** Width, depth, height in document units. */
    size: [number, number, number];
    /** The prop's model/name field (often a default, e.g. an instrument name). */
    model: string;
    /** Face textures (image file names), six faces, empty when a face has no image. */
    faces: string[];
}

export interface DrlPerformer {
    /** The source's stable id for the performer, e.g. "19". Forms refer to performers by it. */
    id: string;
    label: string;
    /** Instrument / role, e.g. "altoSax"; empty for props. */
    instrument: string;
    firstName: string;
    lastName: string;
    year: string;
    /** CSS color, e.g. "rgb(255, 0, 255)". */
    color: string;
    /** One keyframe per set. */
    keyframes: DrlKeyframe[];
    prop?: DrlProp;
}

/** A member slot of a form: the performer id (empty for an unfilled slot) and its spot. */
export type DrlFormMember = { performerId: string; at: DrlXY };

export interface DrlForm {
    name: string;
    /** "curve": a sampled arc/curve or a straight line; "path": a drawn path of nodes and cubic links. */
    kind: "curve" | "path";
    /** Sampled outline or a line's two ends (curve forms), or path items (path forms). */
    outline: DrlXY[];
    pathItems?: DrlPathItem[];
    members: DrlFormMember[];
}

export interface DrlSubset {
    /** Counts from this (sub)set to the next one. */
    counts: number;
    /** The note written on this set's chart (describes the move into it). */
    note: string;
    forms: DrlForm[];
}

export interface DrlSet {
    /** The set and its subsets: index 0 is the set itself, 1… are A, B, … */
    subsets: DrlSubset[];
    /** Tempo, beats per minute, for this set's counts. */
    tempo: number;
}

export interface DrlFloor {
    /** Center to the side edge, in units. A football field's includes its end zones (18). */
    halfWidth: number;
    /** Center to the front edge, in units. */
    halfDepth: number;
}

export interface DrlDocument {
    title: string;
    subtitle: string;
    /** The audio file the drill was written against (a path on the author's machine). */
    audioPath: string;
    performers: DrlPerformer[];
    /** The floor the drill was written on. */
    floor: DrlFloor;
    /** The number of the first set (sets are numbered from here). */
    firstSetNumber: number;
    sets: DrlSet[];
    /** Milliseconds into the audio at which each set starts (one per set). */
    setStartMs: number[];
    /** Audio length in milliseconds, when recorded. */
    audioLengthMs?: number;
}

/** Class names whose first appearance is a fixed stretch read token by token (§5 of the notes). */
const FIELD_BLOCK_CLASSES = 8;

/** Parses `.drl` bytes (or already-decoded text) into a {@link DrlDocument}. */
export function readDrlDocument(input: Uint8Array | string): DrlDocument {
    const text = decodeArchiveBytes(input);
    const a = new TextArchive(
        text,
        typeof input === "string" ? undefined : input,
    );
    const doc = a.object("Document", (a) => {
        a.int(); // unknown
        a.float(); // view zoom
        const meta = a.object("ShowInfo", (a, version) => {
            const title = a.string();
            const subtitle = a.string();
            a.string(); // document path on the author's machine
            a.string(); // directory
            a.string(); // file name
            const audioPath = a.string();
            a.int();
            if (version >= 2) a.int();
            return { title, subtitle, audioPath };
        });
        return a.object("Band", (a) => {
            const count = a.int();
            const performers: DrlPerformer[] = [];
            for (let i = 0; i < count; i++) {
                performers.push(a.object("Performer", readPerformer));
            }
            const trailer = readTrailer(a);
            return { ...meta, performers, ...trailer };
        });
    });
    if (!a.atEnd()) {
        throw new TextArchiveError(
            "Unread data after the end of the drill document",
            a.offset,
        );
    }
    return doc;
}

function readPerformer(a: TextArchive): DrlPerformer {
    const instrument = a.string();
    const firstName = a.string();
    a.int();
    a.int();
    const label = a.object("Label", (a) => a.string());
    const id = a.object("PerformerId", (a) => a.string());
    a.string(); // group / roster name
    const lastName = a.string();
    const year = a.string();
    a.int();
    a.string(); // figure image
    const keyframeCount = a.int();
    const keyframes: DrlKeyframe[] = [];
    for (let i = 0; i < keyframeCount; i++) {
        keyframes.push(a.object("Keyframe", readKeyframe));
    }
    const hasProp = a.int();
    const prop = hasProp
        ? (a.pointer({ Prop: readProp }, "Prop")?.value ?? undefined)
        : undefined;
    a.int();
    const color = a.string();
    a.object("Rgba", (a) => [a.float(), a.float(), a.float(), a.float()]);
    return {
        id,
        label,
        instrument,
        firstName,
        lastName,
        year,
        color,
        keyframes,
        prop,
    };
}

/** A property value carried by every state/change class: a type id, a value and a flag. */
function readValue(a: TextArchive): number {
    return a.object("Value", (a) => {
        a.int(); // property type id
        const v = a.float();
        a.int();
        return v;
    });
}

const readXYZ = (a: TextArchive): DrlXY => {
    const x = a.float();
    const y = a.float();
    a.float(); // z
    return { x, y };
};
const readXY = (a: TextArchive): DrlXY => ({ x: a.float(), y: a.float() });

/** The upper-body angle's mode when it's measured from the direction of travel. */
const ANGLE_FROM_TRAVEL = 1703;

type ChangeValue = Omit<DrlChange, "atCount">;
const CHANGE_READERS = {
    CEAngleUpperBody: (a: TextArchive): ChangeValue => {
        const mode = a.int(); // 0: from the field; ANGLE_FROM_TRAVEL: from the walk
        const angle = a.float();
        readValue(a);
        return {
            kind: "upperBodyAngle",
            value: angle,
            ...(mode === ANGLE_FROM_TRAVEL ? { relativeToTravel: true } : {}),
        };
    },
    CEAngleLowerBody: (a: TextArchive): ChangeValue => {
        const angle = a.float();
        readValue(a);
        return { kind: "lowerBodyAngle", value: angle };
    },
    CEAnimation: (a: TextArchive): ChangeValue => {
        const name = a.string();
        a.float(); // blend time
        readValue(a);
        return { kind: "animation", value: name };
    },
    CEEquipmentChange: (a: TextArchive): ChangeValue => {
        const equipment = a.int();
        readValue(a);
        return { kind: "equipment", value: equipment };
    },
    MoveStyle: (a: TextArchive): ChangeValue => ({
        kind: "moveStyle",
        value: readMoveStyle(a),
    }),
    StepState: (a: TextArchive): ChangeValue => {
        readStepState(a);
        return { kind: "step" };
    },
    ColorName: (a: TextArchive): ChangeValue => ({
        kind: "color",
        value: readColorName(a),
    }),
    Uniform: (a: TextArchive): ChangeValue => ({
        kind: "uniform",
        value: readUniform(a),
    }),
};

function readMoveStyle(a: TextArchive): string {
    return a.object("MoveStyle", (a) => {
        a.int();
        const name = a.string();
        readValue(a);
        return name;
    });
}
function readStepState(a: TextArchive): void {
    a.object("StepState", (a) => {
        a.int();
        readValue(a);
    });
}
function readColorName(a: TextArchive): string {
    return a.object("ColorName", (a) => {
        const name = a.string();
        readValue(a);
        return name;
    });
}
function readUniform(a: TextArchive): string {
    return a.object("Uniform", (a) =>
        a.object("UniformLook", (a) => {
            const name = a.string();
            a.int();
            readValue(a);
            return name;
        }),
    );
}

function readKeyframe(a: TextArchive): DrlKeyframe {
    a.int();
    a.float();
    a.float();
    const equipment = a.int();
    const moveStyle = readMoveStyle(a);
    readStepState(a);
    const colorName = readColorName(a);
    const position = a.object("Position", readXYZ);
    const forms = a.object("FormRefs", (a) => {
        const n = a.collection();
        const out: DrlKeyframe["forms"] = [];
        for (let i = 0; i < n; i++) {
            out.push(
                a.object("FormRef", (a) => {
                    a.int(); // index
                    const name = a.string();
                    a.int();
                    a.int();
                    const facing = a.object("Vec2", readXY);
                    const spacing = a.float();
                    return { name, facing, spacing };
                }),
            );
        }
        return out;
    });
    const uniform = readUniform(a);
    const changes = a.object("Timeline", (a) =>
        a.object("TimelineBody", (a) =>
            a.object("ChangeMap", (a) => {
                const n = a.collection();
                const out: DrlChange[] = [];
                for (let i = 0; i < n; i++) {
                    a.object("ChangeEntry", (a) => {
                        a.int(); // map key (the count)
                        a.pointer(
                            {
                                ChangeGroup: (a) => {
                                    const atCount = a.int();
                                    a.object("ChangeList", (a) => {
                                        const m = a.collection();
                                        for (let j = 0; j < m; j++) {
                                            const change =
                                                a.pointer(CHANGE_READERS);
                                            if (change) {
                                                out.push({
                                                    atCount,
                                                    ...change.value,
                                                });
                                            }
                                        }
                                    });
                                },
                            },
                            "ChangeGroup",
                        );
                    });
                }
                return out;
            }),
        ),
    );
    const legCount = a.int();
    const legs: DrlLeg[] = [];
    for (let i = 0; i < legCount; i++) {
        a.int();
        const path = readPath(a);
        const timing = a.object("LegTiming", (a) => {
            a.int();
            const startSubset = a.int();
            const counts = a.int();
            return { startSubset, counts };
        });
        const endFraction = a.float();
        a.float();
        legs.push({ ...path, ...timing, endFraction });
    }
    return {
        equipment,
        moveStyle,
        colorName,
        position,
        forms,
        uniform,
        changes,
        legs,
    };
}

/** A path object followed by its trailing flag (shared by legs and path forms). */
function readPath(a: TextArchive): {
    generated: boolean;
    items: DrlPathItem[];
} {
    const body = a.object("Path", (a) =>
        a.object("PathBody", (a) =>
            a.object("PathItems", (a) => {
                const generated = a.int() === 1;
                const n = a.int();
                const items: DrlPathItem[] = [];
                for (let i = 0; i < n; i++) items.push(readPathItem(a));
                return { generated, items };
            }),
        ),
    );
    a.int();
    return body;
}

function readPathItem(a: TextArchive): DrlPathItem {
    const lead = a.int();
    if (lead !== 1) {
        throw new TextArchiveError(
            `Unexpected path item lead ${lead}`,
            a.offset,
        );
    }
    // A node is wrapped in two classes; their headers come before its kind, so
    // the first item (always a node) is read through the wrappers directly.
    const nodeSeen = a.knows("PathNode");
    const kind = nodeSeen ? a.peekInt() : 1;
    if (kind === 1) {
        return a.object("PathNode", (a) =>
            a.object("PathNodeBody", (a) => {
                const k = a.int();
                if (k !== 1) {
                    throw new TextArchiveError(`Bad node kind ${k}`, a.offset);
                }
                const at = a.object("Point3", readXYZ);
                const t = a.float();
                return { kind: "node" as const, at, t };
            }),
        );
    }
    const linkKind = a.int();
    return a.object("PathLink", (a) => {
        a.int(); // link kind again
        const handles = a.object("Handles", (a) => {
            const n = a.collection();
            const out: DrlXY[] = [];
            for (let i = 0; i < n; i++) {
                const p = a.pointer({ Point3: readXYZ });
                if (p) out.push(p.value);
            }
            return out;
        });
        if (linkKind === 3 && handles.length === 2) {
            return { kind: "cubic" as const, c1: handles[0]!, c2: handles[1]! };
        }
        if (linkKind === 2 && handles.length === 0)
            return { kind: "line" as const };
        throw new TextArchiveError(
            `Unsupported path link kind ${linkKind} with ${handles.length} handles`,
            a.offset,
        );
    });
}

function readProp(a: TextArchive): DrlProp {
    const size: [number, number, number] = [a.float(), a.float(), a.float()];
    a.float();
    a.float();
    a.float();
    a.int();
    const model = a.string();
    const faces: string[] = [];
    for (let i = 0; i < 6; i++) {
        faces.push(
            a.object("PropFace", (a) => {
                const image = a.string();
                a.float();
                a.float();
                a.int();
                a.int();
                return image;
            }),
        );
    }
    a.int();
    a.float();
    a.float();
    a.float();
    a.float();
    a.object("PropBase", () => undefined);
    return { size, model, faces };
}

/** Everything after the cast: look files, field settings, the set list, audio sync. */
function readTrailer(a: TextArchive) {
    a.int();
    const lookCount = a.int();
    for (let i = 0; i < lookCount; i++) {
        a.string(); // figure model
        a.string(); // uniform file
    }
    // Field and display settings: a fixed run of values whose class headers
    // sit among them (FORMAT-DRL.md §5). Read value by value.
    for (let i = 0; i < 6; i++) a.int();
    a.string(); // label font
    a.string();
    for (let i = 0; i < 3; i++) a.int();
    const floor: DrlFloor = { halfWidth: a.float(), halfDepth: a.float() };
    a.float(); // unknown
    for (let i = 0; i < 5; i++) a.int();
    for (let i = 0; i < 2; i++) a.float();
    for (let i = 0; i < 2; i++) a.int();
    for (let i = 0; i < 40; i++) a.float(); // ten field colors
    for (let i = 0; i < 4; i++) a.int();
    for (let i = 0; i < 2; i++) a.float();
    a.int();
    a.string();
    for (let i = 0; i < 4; i++) a.string(); // grid line colors
    for (let i = 0; i < 7; i++) a.int();
    a.float();
    a.int();
    a.float();
    for (let i = 0; i < 18; i++) a.int();
    const firstSetNumber = a.int();
    const skipped: string[] = [];
    for (let i = 0; i < FIELD_BLOCK_CLASSES; i++) skipped.push(`Field${i}`);
    a.declareSkipped(skipped);

    const sets = a.object("SetList", (a) => {
        const n = a.collection();
        const out: DrlSet[] = [];
        for (let i = 0; i < n; i++) {
            const set = a.pointer({ Set: readSet }, "Set");
            if (set) out.push(set.value);
        }
        return out;
    });
    a.int();
    a.int();
    a.int();
    const frames = a.collection();
    for (let i = 0; i < frames; i++) a.int();
    const msCount = a.collection();
    const setStartMs: number[] = [];
    for (let i = 0; i < msCount; i++) setStartMs.push(a.int());
    a.int();
    a.string(); // audio path again
    const audioLengthMs = a.int();
    a.int();
    return { floor, firstSetNumber, sets, setStartMs, audioLengthMs };
}

function readSet(a: TextArchive): DrlSet {
    const subsets = a.object("SubsetList", (a) => {
        const n = a.collection();
        const out: DrlSubset[] = [];
        for (let i = 0; i < n; i++) {
            const s = a.pointer({ Subset: readSubset }, "Subset");
            if (s) out.push(s.value);
        }
        return out;
    });
    const tempo = a.float();
    return { subsets, tempo };
}

function readSubset(a: TextArchive, version: number): DrlSubset {
    const counts = a.int();
    a.int();
    for (let i = 0; i < 4; i++) a.float(); // chart view
    const note = a.string().replace(/\x0f/g, "\n").trim();
    const forms = a.object("FormList", (a) => {
        a.int();
        a.int();
        const n = a.int();
        const out: DrlForm[] = [];
        for (let i = 0; i < n; i++) out.push(readForm(a));
        return out;
    });
    a.int();
    a.int();
    a.object("SubsetExtra", (a) => [a.int(), a.int()]);
    a.object("SubsetAudio", (a) => [a.string(), a.string()]);
    if (version >= 6) a.int();
    return { counts, note, forms };
}

function readMembers(a: TextArchive): DrlFormMember[] {
    const n = a.collection();
    const out: DrlFormMember[] = [];
    for (let i = 0; i < n; i++) {
        const m = a.pointer(
            {
                FormMember: (a) => {
                    const performerId = a.string();
                    const at = a.pointer({ Position: readXYZ });
                    return { performerId, at: at?.value ?? { x: 0, y: 0 } };
                },
            },
            "FormMember",
        );
        if (m) out.push(m.value);
    }
    return out;
}

const readMemberList = (a: TextArchive): DrlFormMember[] =>
    a.object("MemberList", (a) => a.object("MemberListBody", readMembers));

function readFormBase(a: TextArchive): string {
    a.int(); // form type again
    a.int();
    a.int();
    a.int();
    a.object("FormLabel", (a) => {
        for (let i = 0; i < 5; i++) a.float();
    });
    return a.string();
}

const FORM_CURVE = 504;
const FORM_LINE = 501;
const FORM_PATH = 500;

function readForm(a: TextArchive): DrlForm {
    const type = a.int();
    if (type === FORM_CURVE) {
        return a.object("CurveForm", (a) => {
            const outline = a.object("Outline", (a) => {
                const n = a.collection();
                const out: DrlXY[] = [];
                for (let i = 0; i < n; i++) {
                    const p = a.pointer({ Vec2: readXY });
                    if (p) out.push(p.value);
                }
                return out;
            });
            a.int();
            for (let i = 0; i < 10; i++) a.float(); // curve parameters
            for (let i = 0; i < 6; i++) a.int();
            const members = readMemberList(a);
            const name = readFormBase(a);
            return { name, kind: "curve" as const, outline, members };
        });
    }
    if (type === FORM_LINE) {
        return a.object("LineForm", (a) => {
            const ends = a.int();
            if (ends !== 2) {
                throw new TextArchiveError(
                    `Unsupported line form with ${ends} ends`,
                    a.offset,
                );
            }
            const outline = [readXY(a), readXY(a)];
            a.float(); // spacing between members, in 8-to-5 steps
            for (let i = 0; i < 5; i++) a.int();
            const members = readMemberList(a);
            const name = readFormBase(a);
            return { name, kind: "curve" as const, outline, members };
        });
    }
    if (type === FORM_PATH) {
        return a.object("PathForm", (a) => {
            a.float(); // length
            a.int();
            const n = a.collection();
            let pathItems: DrlPathItem[] = [];
            for (let i = 0; i < n; i++) pathItems = readPath(a).items;
            const members = readMembers(a);
            const name = readFormBase(a);
            const outline = pathItems
                .filter((i): i is DrlPathNode => i.kind === "node")
                .map((i) => i.at);
            return {
                name,
                kind: "path" as const,
                outline,
                pathItems,
                members,
            };
        });
    }
    throw new TextArchiveError(`Unknown form type ${type}`, a.offset);
}
