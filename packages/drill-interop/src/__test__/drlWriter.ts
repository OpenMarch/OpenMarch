/**
 * Test-only: writes small `.drl` drill text archives, so the reader runs in CI without the real,
 * licensed files. It follows the archive's own bookkeeping (a class header on first use, class
 * ids in order of first use, exported names on a named class's first pointer), so files that
 * meet classes in a different order than the real sample (a prop first, no forms) still read.
 *
 * It proves the reader is consistent with this understanding of the format; real files are what
 * prove the understanding (see FORMAT-DRL.md). Values the reader skips are written as the real
 * sample writes them, with nothing from any show.
 */

type XY = { x: number; y: number };

export type SynthNode = { kind: "node"; at: XY; t: number };
export type SynthItem =
    | SynthNode
    | { kind: "line" }
    | { kind: "cubic"; c1: XY; c2: XY };

export interface SynthLeg {
    items: SynthItem[];
    startSubset: number;
    counts: number;
    endFraction: number;
}

export interface SynthPerformer {
    id: string;
    label: string;
    instrument?: string;
    firstName?: string;
    lastName?: string;
    color?: string;
    prop?: { width: number; depth: number; height: number };
    /** One per set */
    keyframes: {
        at: XY;
        legs?: SynthLeg[];
        /** The source's equipment id at the set; 0 when left out */
        equipment?: number;
        changes?: SynthChange[];
    }[];
}

/** A change in a keyframe's change list, `atCount` counts into the move out of its set */
export type SynthChange = { atCount: number } & (
    | { kind: "upper"; angle: number; fromTravel?: boolean }
    | { kind: "lower"; angle: number }
    | { kind: "animation"; name: string }
    | { kind: "equipment"; id: number }
);

export interface SynthForm {
    name: string;
    /** "curve" when left out. A line's outline is its two ends. */
    kind?: "curve" | "line";
    outline: XY[];
    members: { performerId: string; at: XY }[];
}

export interface SynthSet {
    tempo: number;
    subsets: { counts: number; note?: string; forms?: SynthForm[] }[];
}

export interface SynthShow {
    /** Write the older release's layout, where some classes have one value fewer. */
    olderWriter?: boolean;
    /** Half the floor's width and depth, in units. A football field when left out. */
    floor?: { halfWidth: number; halfDepth: number };
    title?: string;
    audioPath?: string;
    firstSetNumber: number;
    performers: SynthPerformer[];
    sets: SynthSet[];
    setStartMs?: number[];
}

class Writer {
    private readonly tokens: string[] = [];
    private readonly ids = new Map<string, number>();
    private next = 0;

    int(v: number) {
        this.tokens.push(String(Math.trunc(v)));
    }
    float(v: number) {
        this.tokens.push(v.toExponential(9));
    }
    double(v: number) {
        this.tokens.push(v.toExponential(17));
    }
    /** A string's length is its byte count, as the source app writes it (UTF-8 here) */
    str(s: string) {
        this.tokens.push(String(new TextEncoder().encode(s).length));
        this.tokens.push(s);
    }
    /** A plain object: its class header the first time */
    obj(name: string, version: number, body: () => void) {
        if (!this.ids.has(name)) {
            this.ids.set(name, this.next++);
            this.int(0);
            this.int(version);
        }
        body();
    }
    /** A pointer: the class id, then (first time) its exported name and header */
    ptr(name: string, version: number, exported: boolean, body: () => void) {
        const known = this.ids.get(name);
        if (known !== undefined) {
            this.int(known);
        } else {
            const id = this.next++;
            this.ids.set(name, id);
            this.int(id);
            if (exported) this.str(name);
            this.int(0);
            this.int(version);
        }
        body();
    }
    /** Classes the reader registers without reading their headers */
    skipClasses(n: number) {
        this.next += n;
    }
    text(): string {
        return `22 serialization::archive 14 ${this.tokens.join(" ")}`;
    }
}

const value = (w: Writer, typeId: number) =>
    w.obj("Value", 0, () => {
        w.int(typeId);
        w.float(0);
        w.int(1);
    });

const xyz = (w: Writer, p: XY) => {
    w.float(p.x);
    w.float(p.y);
    w.float(0);
};

function path(w: Writer, items: SynthItem[], generated: boolean) {
    w.obj("Path", 0, () =>
        w.obj("PathBody", 0, () =>
            w.obj("PathItems", 1, () => {
                w.int(generated ? 1 : 0);
                w.int(items.length);
                for (const item of items) {
                    w.int(1);
                    if (item.kind === "node") {
                        w.obj("PathNode", 0, () =>
                            w.obj("PathNodeBody", 0, () => {
                                w.int(1);
                                w.obj("Point3", 0, () => xyz(w, item.at));
                                w.float(item.t);
                            }),
                        );
                    } else {
                        const kind = item.kind === "line" ? 2 : 3;
                        w.int(kind);
                        w.obj("PathLink", 0, () => {
                            w.int(kind);
                            w.obj("Handles", 0, () => {
                                const handles =
                                    item.kind === "cubic"
                                        ? [item.c1, item.c2]
                                        : [];
                                w.int(handles.length);
                                w.int(0);
                                for (const h of handles) {
                                    w.ptr("Point3", 0, false, () => xyz(w, h));
                                }
                            });
                        });
                    }
                }
            }),
        ),
    );
    w.int(1);
}

function keyframe(
    w: Writer,
    kf: SynthPerformer["keyframes"][number],
    next: XY,
    setCounts: number,
) {
    w.int(0);
    w.float(0);
    w.float(0);
    w.int(kf.equipment ?? 0);
    w.obj("MoveStyle", 2, () => {
        w.int(1713);
        w.str("Set");
        value(w, 1705);
    });
    w.obj("StepState", 0, () => {
        w.int(1720);
        value(w, 1706);
    });
    w.obj("ColorName", 0, () => {
        w.str("Red");
        value(w, 1707);
    });
    w.obj("Position", 0, () => xyz(w, kf.at));
    w.obj("FormRefs", 0, () => {
        w.int(1);
        w.int(0);
        w.obj("FormRef", 0, () => {
            w.int(0);
            w.str("");
            w.int(0);
            w.int(0);
            w.obj("Vec2", 0, () => {
                w.float(0);
                w.float(1);
            });
            w.float(30);
        });
    });
    w.obj("Uniform", 0, () =>
        w.obj("UniformLook", 0, () => {
            w.str("Look");
            w.int(0);
            value(w, 1708);
        }),
    );
    w.obj("Timeline", 0, () =>
        w.obj("TimelineBody", 1, () =>
            w.obj("ChangeMap", 0, () => changeMap(w, kf.changes ?? [])),
        ),
    );
    const legs = kf.legs ?? [
        {
            items: [
                { kind: "node" as const, at: kf.at, t: 0 },
                { kind: "line" as const },
                { kind: "node" as const, at: next, t: 1 },
            ],
            startSubset: 0,
            counts: setCounts,
            endFraction: 1,
        },
    ];
    w.int(legs.length);
    for (const leg of legs) {
        w.int(0);
        path(w, leg.items, kf.legs === undefined);
        w.obj("LegTiming", 3, () => {
            w.int(0);
            w.int(leg.startSubset);
            w.int(leg.counts);
        });
        w.float(leg.endFraction);
        w.float(1);
    }
}

/** One entry per count, each a group of that count's changes */
function changeMap(w: Writer, changes: SynthChange[]) {
    const counts = [...new Set(changes.map((c) => c.atCount))].sort(
        (a, b) => a - b,
    );
    w.int(counts.length);
    w.int(0);
    for (const count of counts) {
        const group = changes.filter((c) => c.atCount === count);
        w.obj("ChangeEntry", 0, () => {
            w.int(count);
            w.ptr("ChangeGroup", 0, false, () => {
                w.int(count);
                w.obj("ChangeList", 0, () => {
                    w.int(group.length);
                    w.int(0);
                    for (const c of group) change(w, c);
                });
            });
        });
    }
}

function change(w: Writer, c: SynthChange) {
    switch (c.kind) {
        case "upper":
            return w.ptr("CEAngleUpperBody", 0, true, () => {
                w.int(c.fromTravel ? 1703 : 0);
                w.float(c.angle);
                value(w, 1702);
            });
        case "lower":
            return w.ptr("CEAngleLowerBody", 0, true, () => {
                w.float(c.angle);
                value(w, 1704);
            });
        case "animation":
            return w.ptr("CEAnimation", 0, true, () => {
                w.str(c.name);
                w.float(0.5);
                value(w, 1709);
            });
        case "equipment":
            return w.ptr("CEEquipmentChange", 0, true, () => {
                w.int(c.id);
                value(w, 1710);
            });
    }
}

function performer(w: Writer, p: SynthPerformer, show: SynthShow) {
    w.str(p.prop ? "" : (p.instrument ?? "trumpet"));
    w.str(p.firstName ?? "First");
    w.int(0);
    w.int(0);
    w.obj("Label", 0, () => w.str(p.label));
    w.obj("PerformerId", 0, () => w.str(p.id));
    w.str("Roster");
    w.str(p.lastName ?? "Last");
    w.str("1st");
    w.int(5);
    w.str("figure.png");
    w.int(p.keyframes.length);
    p.keyframes.forEach((kf, i) => {
        const set = show.sets[i]!;
        const counts = set.subsets.reduce((a, s) => a + s.counts, 0);
        const next = p.keyframes[i + 1]?.at ?? kf.at;
        w.obj("Keyframe", 3, () => keyframe(w, kf, next, counts));
    });
    if (p.prop) {
        const prop = p.prop;
        w.int(1);
        w.ptr("Prop", 4, true, () => {
            w.float(prop.width);
            w.float(prop.depth);
            w.float(prop.height);
            w.float(1);
            w.float(0);
            w.float(0);
            w.int(0);
            w.str("Box");
            for (let i = 0; i < 6; i++) {
                w.obj("PropFace", 0, () => {
                    w.str("");
                    w.float(1);
                    w.float(1);
                    w.int(0);
                    w.int(0);
                });
            }
            w.int(1);
            for (let i = 0; i < 4; i++) w.float(0);
            w.obj("PropBase", 4, () => undefined);
        });
    } else {
        w.int(0);
    }
    w.int(1);
    w.str(p.color ?? "rgb(255, 0, 0)");
    w.obj("Rgba", 0, () => {
        w.float(1);
        w.float(0);
        w.float(0);
        w.float(1);
    });
}

function form(w: Writer, f: SynthForm) {
    const type = f.kind === "line" ? 501 : 504;
    w.int(type);
    w.obj(type === 501 ? "LineForm" : "CurveForm", 0, () => {
        if (type === 501) {
            w.int(f.outline.length);
            for (const p of f.outline) {
                w.float(p.x);
                w.float(p.y);
            }
            w.float(4);
            for (const v of [f.members.length, 1, 1, 0, 0]) w.int(v);
        } else {
            curveShape(w, f);
        }
        w.obj("MemberList", 4, () =>
            w.obj("MemberListBody", 0, () => {
                w.int(f.members.length);
                w.int(0);
                for (const m of f.members) {
                    w.ptr("FormMember", 0, false, () => {
                        w.str(m.performerId);
                        w.ptr("Position", 0, false, () => xyz(w, m.at));
                    });
                }
            }),
        );
        w.int(type);
        w.int(1);
        w.int(0);
        w.int(1);
        w.obj("FormLabel", 0, () => {
            w.double(0);
            for (let i = 0; i < 4; i++) w.float(0);
        });
        w.str(f.name);
    });
}

function curveShape(w: Writer, f: SynthForm) {
    w.obj("Outline", 0, () => {
        w.int(f.outline.length);
        w.int(0);
        for (const p of f.outline) {
            w.ptr("Vec2", 0, false, () => {
                w.float(p.x);
                w.float(p.y);
            });
        }
    });
    w.int(4);
    for (let i = 0; i < 10; i++) w.float(0);
    for (const v of [f.members.length, f.outline.length, 1, 1, 0, 0]) w.int(v);
}

/** Writes `show` as a `.drl` text archive. */
export function writeDrl(show: SynthShow): string {
    const w = new Writer();
    w.obj("Document", 5, () => {
        w.int(show.olderWriter ? 24 : 25);
        w.float(0.9);
        w.obj("ShowInfo", show.olderWriter ? 1 : 2, () => {
            w.str(show.title ?? "Synthetic");
            w.str("");
            w.str("C:\\Shows\\synthetic.drl");
            w.str("C:\\Shows");
            w.str("synthetic.drl");
            w.str(show.audioPath ?? "C:\\Shows\\music.mp3");
            w.int(50);
            if (!show.olderWriter) w.int(65);
        });
        w.obj("Band", 7, () => {
            w.int(show.performers.length);
            for (const p of show.performers) {
                w.obj("Performer", 6, () => performer(w, p, show));
            }
            trailer(w, show);
        });
    });
    return w.text();
}

function trailer(w: Writer, show: SynthShow) {
    w.int(0);
    w.int(0); // no look files
    for (const v of [1, 1, 0, 243, 0, 0]) w.int(v);
    w.str("1;24;-32;0;0;0;700;0;0;0;1;0;0;2;48;Courier New");
    w.str("NONE");
    for (const v of [0, 10, 2]) w.int(v);
    const floor = show.floor ?? { halfWidth: 18, halfDepth: 7.875 };
    for (const v of [floor.halfWidth, floor.halfDepth, 2.625]) w.float(v);
    for (const v of [413, 2, 4, 4, 2]) w.int(v);
    w.float(7.5);
    w.float(7.5);
    w.int(0);
    w.int(0);
    for (let i = 0; i < 40; i++) w.float(1);
    for (const v of [600, 421, 0, 2]) w.int(v);
    w.float(1);
    w.float(1);
    w.int(1);
    w.str("");
    for (let i = 0; i < 4; i++) w.str("rgb(140, 140, 140)");
    for (const v of [43, 0, 1, 0, 0, 0, 0]) w.int(v);
    w.float(0);
    w.int(1);
    w.float(-floor.halfDepth);
    for (const v of [0, 0, 0, 0, 0, 1, 0, 0, 1, 1, 0, 1, 0, 1, 1, 12, 0, 1]) {
        w.int(v);
    }
    w.int(show.firstSetNumber);
    w.skipClasses(8);
    w.obj("SetList", 0, () => {
        w.int(show.sets.length);
        w.int(0);
        for (const set of show.sets) {
            w.ptr("Set", 1, false, () => {
                w.obj("SubsetList", 0, () => {
                    w.int(set.subsets.length);
                    w.int(0);
                    for (const s of set.subsets) {
                        w.ptr("Subset", show.olderWriter ? 5 : 6, false, () => {
                            w.int(s.counts);
                            w.int(0);
                            w.double(0.08);
                            w.double(0.08);
                            w.float(-12);
                            w.float(30);
                            w.str((s.note ?? "").replace(/\n/g, "\x0f"));
                            w.obj("FormList", 0, () => {
                                w.int(0);
                                w.int(0);
                                w.int(s.forms?.length ?? 0);
                                for (const f of s.forms ?? []) form(w, f);
                            });
                            w.int(0);
                            w.int(2);
                            w.obj("SubsetExtra", 0, () => {
                                w.int(0);
                                w.int(0);
                            });
                            w.obj("SubsetAudio", 1, () => {
                                w.str("None");
                                w.str("None");
                            });
                            if (!show.olderWriter) w.int(0);
                        });
                    }
                });
                w.float(set.tempo);
            });
        }
    });
    w.int(0);
    w.int(1);
    w.int(1);
    const ms = show.setStartMs ?? [];
    w.int(ms.length);
    w.int(0);
    for (const m of ms) w.int(Math.round(m / 50));
    w.int(ms.length);
    w.int(0);
    for (const m of ms) w.int(m);
    w.int(1);
    w.str(show.audioPath ?? "C:\\Shows\\music.mp3");
    w.int(120000);
    w.int(0);
}

/** {@link writeDrl} as the file's bytes (strings in UTF-8). */
export function writeDrlBytes(show: SynthShow): Uint8Array {
    return new TextEncoder().encode(writeDrl(show));
}
