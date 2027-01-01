/**
 * The rows a cue lane draws (docs/timeline/ui.md, UI-39): fixed rows about people, the same for
 * every kind of cue, so a show of 250 reads the way a score does.
 *
 * - An "Everyone" row at the top, about everyone who takes the lane's kind of cue: how one mark
 *   writes for the whole band (UI-41). Not in a show of one row, where that row is everyone.
 * - A row per family, in the app's own order, which opens into a row per section. A family with
 *   one section in the show is that section's row.
 * - Under them a "Groups" row, which opens into one row per saved group (tag).
 * - Never a row per person: one person's moves are in the exact-moves list.
 * - A "Selected" row pinned above them while people are selected, unless the selection is exactly
 *   one of the rows shown, which is then marked instead.
 *
 * Pure: who is in each row, and which rows show. What a row draws is `consolidate/`.
 */
import { getSectionObjectByName } from "@/global/classes/Sections";
import { familyOfSection, type Roster } from "../consolidate";

export type RowKind =
    | "selected"
    | "band"
    | "family"
    | "section"
    | "groups"
    | "tag";

export interface TreeRow {
    /** Stable while it is the same row: "family:Brass", "section:Trumpet", "tag:3" */
    readonly key: string;
    readonly kind: RowKind;
    /** The family's, section's or saved group's own name; none for the rows the UI words */
    readonly name: string;
    /** In the order the row reads them: sections in the app's order, drill order inside each */
    readonly people: readonly number[];
    readonly children: readonly TreeRow[];
}

export interface RowTree {
    /** Families and the sections that stand alone, in the app's order */
    readonly top: readonly TreeRow[];
    /** The "Groups" row with a row per saved group; null when the show has none */
    readonly groups: TreeRow | null;
    /** Everyone in the tree, in row order */
    readonly everyone: readonly number[];
}

export const SELECTED_KEY = "selected";
export const BAND_KEY = "band";
export const GROUPS_KEY = "groups";

/**
 * The show's rows. `takes` leaves out whoever takes no cue of the lane's kind, and with them any
 * row left with nobody.
 */
export function buildRowTree(
    roster: Roster,
    takes?: (id: number) => boolean,
): RowTree {
    const bySection = new Map<string, { id: number; order: number }[]>();
    for (const m of roster.marchers) {
        if (takes && !takes(m.id)) continue;
        const list = bySection.get(m.section);
        const entry = { id: m.id, order: m.drill_order };
        if (list) list.push(entry);
        else bySection.set(m.section, [entry]);
    }
    // Sections in the app's own order: by family, then score order (the sort is stable, so
    // sections the app doesn't know keep the order they came in)
    const names = [...bySection.keys()].sort((a, b) =>
        getSectionObjectByName(a).compareTo(getSectionObjectByName(b)),
    );
    const sectionRow = (name: string): TreeRow => ({
        key: `section:${name}`,
        kind: "section",
        name,
        people: bySection
            .get(name)!
            .sort((a, b) => a.order - b.order)
            .map((entry) => entry.id),
        children: [],
    });
    const top: TreeRow[] = [];
    const families = new Map<string, TreeRow[]>();
    const order: (string | TreeRow)[] = [];
    for (const name of names) {
        const family = familyOfSection(name);
        const row = sectionRow(name);
        if (family === undefined) {
            order.push(row);
            continue;
        }
        const list = families.get(family);
        if (list) list.push(row);
        else {
            families.set(family, [row]);
            order.push(family);
        }
    }
    for (const entry of order) {
        if (typeof entry !== "string") {
            top.push(entry);
            continue;
        }
        const sections = families.get(entry)!;
        // A family of one section is that section
        if (sections.length === 1) top.push(sections[0]!);
        else
            top.push({
                key: `family:${entry}`,
                kind: "family",
                name: entry,
                people: sections.flatMap((section) => section.people),
                children: sections,
            });
    }
    const everyone = top.flatMap((row) => row.people);
    const place = new Map(everyone.map((id, i) => [id, i]));
    const tags = (roster.tags ?? []).flatMap((tag): TreeRow[] => {
        const people = tag.ids
            .filter((id) => place.has(id))
            .sort((a, b) => place.get(a)! - place.get(b)!);
        return people.length === 0
            ? []
            : [
                  {
                      key: `tag:${tag.id}`,
                      kind: "tag",
                      name: tag.name,
                      people,
                      children: [],
                  },
              ];
    });
    return {
        top,
        groups:
            tags.length === 0
                ? null
                : {
                      key: GROUPS_KEY,
                      kind: "groups",
                      name: "",
                      people: [],
                      children: tags,
                  },
        everyone,
    };
}

/** The most family and section rows a show may have for its families to start open */
export const OPEN_ROWS_MAX = 10;

/**
 * Whether the families start open: only while every family and section row together is no more
 * than ten, so a small band shows its sections and a big one starts as its families.
 */
export function familiesStartOpen(tree: RowTree): boolean {
    let rows = 0;
    for (const row of tree.top) rows += 1 + row.children.length;
    return rows <= OPEN_ROWS_MAX;
}

/** A row as the lane shows it */
export interface ShownRow {
    readonly key: string;
    readonly kind: RowKind;
    readonly name: string;
    readonly people: readonly number[];
    /** 1 for a row inside an open family or the Groups row */
    readonly depth: 0 | 1;
    /** How many rows it opens into; 0 for a row that doesn't open */
    readonly opens: number;
    readonly open: boolean;
    /** The "Groups" row draws nothing of its own */
    readonly draws: boolean;
}

/**
 * The rows that show, top to bottom, for what the user has opened and closed (`open`, by row
 * key). A family they haven't touched follows `familiesStartOpen`; the Groups row starts closed.
 */
export function shownRows(
    tree: RowTree,
    open: Readonly<Record<string, boolean | undefined>> = {},
): ShownRow[] {
    const familiesOpen = familiesStartOpen(tree);
    const out: ShownRow[] = [];
    const add = (row: TreeRow, startsOpen: boolean) => {
        const isOpen = row.children.length > 0 && (open[row.key] ?? startsOpen);
        out.push({
            key: row.key,
            kind: row.kind,
            name: row.name,
            people: row.people,
            depth: 0,
            opens: row.children.length,
            open: isOpen,
            draws: row.kind !== "groups",
        });
        if (!isOpen) return;
        for (const child of row.children)
            out.push({
                key: child.key,
                kind: child.kind,
                name: child.name,
                people: child.people,
                depth: 1,
                opens: 0,
                open: false,
                draws: true,
            });
    };
    // Everyone, above the families: the whole band as one row. A show of one row needs none
    if (tree.top.length > 1)
        out.push({
            key: BAND_KEY,
            kind: "band",
            name: "",
            people: tree.everyone,
            depth: 0,
            opens: 0,
            open: false,
            draws: true,
        });
    for (const row of tree.top) add(row, familiesOpen);
    if (tree.groups) add(tree.groups, false);
    return out;
}

/** How the selection shows on the rows */
export interface RowSelection {
    /**
     * The selected people who are in the lane's rows, in row order: the "Selected" row's people.
     * Empty when it isn't pinned (nobody selected, or one of the rows is exactly them)
     */
    readonly pinned: readonly number[];
    /** The shown row that is exactly the selection, which is marked instead; null with none */
    readonly exact: string | null;
    /** How many of each shown row's people are selected, for rows holding some of them */
    readonly counts: ReadonlyMap<string, number>;
}

const NO_SELECTION: RowSelection = {
    pinned: [],
    exact: null,
    counts: new Map(),
};

export function selectionOnRows(
    tree: RowTree,
    rows: readonly ShownRow[],
    selectedIds: readonly number[],
): RowSelection {
    if (selectedIds.length === 0) return NO_SELECTION;
    const selected = new Set(selectedIds);
    const people = tree.everyone.filter((id) => selected.has(id));
    if (people.length === 0) return NO_SELECTION;
    const counts = new Map<string, number>();
    let exact: string | null = null;
    for (const row of rows) {
        if (!row.draws) continue;
        let count = 0;
        for (const id of row.people) if (selected.has(id)) count++;
        if (count === 0) continue;
        // The Everyone row holds whoever is selected: a count on it would say nothing
        if (row.key !== BAND_KEY) counts.set(row.key, count);
        if (
            exact === null &&
            count === people.length &&
            row.people.length === count
        )
            exact = row.key;
    }
    return { pinned: exact === null ? people : [], exact, counts };
}

/**
 * The one row a lane draws while its tab isn't open: the selected people who take its cues, else
 * the whole band.
 */
export function closedLaneRow(
    tree: RowTree,
    selectedIds: readonly number[],
): { readonly key: string; readonly people: readonly number[] } {
    if (selectedIds.length > 0) {
        const selected = new Set(selectedIds);
        const people = tree.everyone.filter((id) => selected.has(id));
        if (people.length > 0) return { key: SELECTED_KEY, people };
    }
    return { key: BAND_KEY, people: tree.everyone };
}

/** How many rows of a lane's rows area show at once: the rest scroll inside it */
export function rowsRoom(windowHeight: number): number {
    // The field keeps the room: three rows in a short window, one more per 60 px, eight at most
    return Math.max(3, Math.min(8, 3 + Math.floor((windowHeight - 700) / 60)));
}

/**
 * The rows area's room in Animate, where the lanes of the tabs that aren't open are no longer
 * drawn under the open one (UI-41): each of the `leftOut` lanes was a row, and the open lane's
 * rows take that height, so the timeline is no taller than it was. Only in a window with height
 * to spare (one row per 60 px over 700): a short one gives the height to the field instead.
 */
export function rowsRoomWith(windowHeight: number, leftOut: number): number {
    const spare = Math.max(0, Math.floor((windowHeight - 700) / 60));
    return rowsRoom(windowHeight) + Math.min(leftOut, spare);
}
