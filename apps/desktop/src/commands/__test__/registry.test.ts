import { describe, expect, it as plainIt } from "vitest";
import { z } from "zod";
import { describeDbTests } from "@/test/base";
import { ACTIONS } from "@/shortcuts/definitions";
import { configureFieldCommand } from "../configureField";
import { REFUSAL_CODES } from "../result";
import { N_TO_5_HINT } from "../spacing";
import {
    agentCommands,
    agentToolOf,
    agentTools,
    commandOutputSchema,
    COMMANDS,
} from "../registry";
import { runCommand } from "../runCommand";
import { agentResult } from "@/agents/agentResults";
import { swapMarchersCommand } from "../swapMarchers";

/** The result schema as an agent is told it, read back, to check results against */
const advertisedResult = z.fromJSONSchema(commandOutputSchema());

/**
 * Parameters for every agent tool: valid ones (run as a dry run, so nothing is written) and
 * invalid ones. A new flagged command must add its own here.
 */
const EXAMPLES: Record<string, { valid: unknown[]; invalid: unknown[] }> = {
    // Placing a shape needs a show with pages and a running timeline: its valid calls are in
    // placeShape.test.ts
    place_shape: {
        valid: [],
        invalid: [
            {},
            {
                performers: [1, 2],
                shape: { kind: "circle", center: { x_steps: 0, y_steps: 30 } },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: { kind: "star", center: { x_steps: 0, y_steps: 30 } },
            },
            {
                performers: [1, 1],
                when: { page: 2 },
                shape: { kind: "circle", center: { x_steps: 0, y_steps: 30 } },
            },
            {
                performers: { section: "" },
                when: { page: 2 },
                shape: { kind: "box", center: { x_steps: 0, y_steps: 30 } },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: { kind: "box", center: { x_steps: 0 }, columns: 2 },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: {
                    kind: "circle",
                    center: { x_steps: 0, y_steps: 30 },
                    columns: 2,
                },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: {
                    kind: "box",
                    center: { x_steps: 0, y_steps: 30 },
                    columns: 1.5,
                },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: {
                    kind: "line",
                    start: { x_steps: 0 },
                    end: { x_steps: 4, y_steps: 30 },
                },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: {
                    kind: "arc",
                    start: { x_steps: -4, y_steps: 30 },
                    end: { x_steps: 4, y_steps: 30 },
                    ends: "square",
                },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: { kind: "group" },
                order: "by_hand",
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: { kind: "group", center: { x_steps: 0, y_steps: 30 } },
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                shape: {
                    kind: "line",
                    points: [{ x_steps: 0, y_steps: 30 }],
                },
                keep_shape: "no",
            },
        ],
    },
    edit_shape: {
        valid: [],
        invalid: [
            {},
            { shape: 1 },
            { shape: 0, when: { page: 2 }, rotation_degrees: 45 },
            { shape: 1, when: { page: 2 }, flip: "diagonal" },
            { shape: 1, when: { page: 2 }, ends: "square" },
            { shape: 1, when: { page: 2 }, row_counts: [] },
            {
                shape: 1,
                when: { page: 2 },
                points: [{ x_steps: 0, y_steps: 10 }],
            },
            { shape: 1, when: { page: 2 }, extra: true },
            { shape: 1, when: { page: 2 }, order: "random" },
            { shape: 1, when: { page: 2 }, recalculate: false },
            { shape: 1, when: { page: 2 }, seed: 0 },
            {
                shape: 1,
                when: { page: 2 },
                assignment: [{ performer: 1, spot: -1 }],
            },
        ],
    },
    ungroup_shape: {
        valid: [],
        invalid: [
            {},
            { shape: 1 },
            { shape: 0, when: { page: 2 } },
            { shape: 1, when: {} },
            { shape: 1, when: { page: 2 }, extra: true },
        ],
    },
    // The path tools need a show with moves and a running timeline: their valid calls are in
    // paths.test.ts
    set_path: {
        valid: [],
        invalid: [
            {},
            { performers: [1], points: [{ x_steps: 0, y_steps: 30 }] },
            { performers: [1], when: { page: 2 }, points: [] },
            {
                performers: [],
                when: { page: 2 },
                points: [{ x_steps: 0, y_steps: 30 }],
            },
            {
                performers: [1, 1],
                when: { page: 2 },
                points: [{ x_steps: 0, y_steps: 30 }],
            },
            {
                performers: [1],
                when: { page: 2 },
                points: [{ x_steps: 0 }],
            },
            {
                performers: [1],
                when: { page: 2 },
                points: [{ x_steps: 0, y_steps: 30, tension: 1 }],
            },
        ],
    },
    remove_path: {
        valid: [],
        invalid: [
            {},
            { performers: [1] },
            { performers: [], when: { page: 2 } },
        ],
    },
    set_follow: {
        valid: [],
        invalid: [
            {},
            {
                performers: [1],
                when: { page: 2 },
                trail: [{ x_steps: 0, y_steps: 30 }],
            },
            { performers: [1, 2], when: { page: 2 }, trail: [] },
            {
                performers: [1, 2],
                when: { page: 2 },
                trail: [{ x_steps: 0, y_steps: 30 }],
                ends: "ripple",
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                trail: [{ x_steps: 0, y_steps: 30 }],
                spacing_steps: 0,
            },
            {
                performers: [1, 2],
                when: { page: 2 },
                trail: [{ x_steps: 0, y_steps: 30 }],
                leader: 0,
            },
        ],
    },
    set_marcher_order: {
        valid: [],
        invalid: [
            {},
            { action: "set", performers: [1, 2] },
            { action: "set", performers: [1], when: { page: 2 } },
            { action: "sort", performers: [1, 2], when: { page: 2 } },
            { action: "reverse", performers: [1, 1], when: { page: 2 } },
        ],
    },
    configure_field: {
        valid: [
            { template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES" },
            { template: "PRO_FOOTBALL_FIELD_NO_END_ZONES", keep: "lines" },
            { settings: { step_size_inches: 30, use_hashes: false } },
            { lines: [{ op: "add", axis: "x" }] },
            {
                template: "COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES",
                lines: [{ op: "remove", lines: [{ axis: "x", steps: 80 }] }],
            },
        ],
        invalid: [
            {},
            { template: 3 },
            { template: "MOON" },
            { template: "PRO_FOOTBALL_FIELD_NO_END_ZONES", keep: "all" },
            { template: "PRO_FOOTBALL_FIELD_NO_END_ZONES", extra: true },
            { keep: "none" },
            { settings: { step_size: 30 } },
            { settings: { image_opacity: 2 } },
            { lines: [] },
            { lines: [{ op: "spin", axis: "x" }] },
            { lines: [{ op: "remove", lines: [{ axis: "x", steps: 3.3 }] }] },
            {
                lines: [
                    {
                        op: "move",
                        lines: [{ axis: "x", steps: 0 }],
                        by: 1,
                        to: 2,
                    },
                ],
            },
            null,
            [],
        ],
    },
    // Swap and Split need a show with pages and a running timeline: their valid calls are in
    // swapMarchers.test.ts and pages.test.ts
    swap_marchers: {
        valid: [],
        invalid: [
            {},
            { marchers: [1] },
            { marchers: [1, 2], when: { page: "2" } },
            { marchers: [1, 2], when: { page: 2, context: "cx_1" } },
            { marchers: [1, 2], when: {} },
            { marchers: [1, 2], where: { page: 2 } },
        ],
    },
    add_pages: {
        valid: [{ counts: [8] }, { counts: [16, 16, 4] }],
        invalid: [
            {},
            { counts: [] },
            { counts: [0] },
            { counts: [8.5] },
            { counts: 8 },
        ],
    },
    // Position edits need a show with a running timeline: their valid calls are in arrange.test.ts
    arrange_performers: {
        valid: [],
        invalid: [
            {},
            { performers: [1, 2], op: "align" },
            { performers: [], op: "round_to_grid" },
            { performers: [1, 1], op: "line_side_to_side" },
            { performers: [1, 2], op: "line_side_to_side", pivot: { x: 1 } },
            { performers: [1, 2], op: "rotate" },
            { performers: [1, 2], op: "rotate", degrees: 720 },
            { performers: [1, 2], op: "line_side_to_side", degrees: 90 },
            { performers: [1, 2], op: "rotate", degrees: 9, pivot: "middle" },
            { performers: [1, 2], op: "round_to_grid", spacing_steps: 2 },
            { performers: [1, 2], op: "space_side_to_side", spacing_steps: 0 },
        ],
    },
    move_performers: {
        valid: [],
        invalid: [
            {},
            { performers: [1], toward: "up", steps: 4 },
            { performers: [1], toward: "front", steps: -4 },
            { performers: [1], toward: "front" },
        ],
    },
    place_performers: {
        valid: [],
        invalid: [
            {},
            { positions: [] },
            { positions: [{ performer: 1, x_steps: 0 }] },
            {
                positions: [
                    { performer: 1, x_steps: 0, y_steps: 0 },
                    { performer: 1, x_steps: 4, y_steps: 0 },
                ],
            },
        ],
    },
    clear_positions: {
        valid: [],
        invalid: [
            {},
            { performers: [], page: 2 },
            { performers: "some", page: 2 },
            { performers: [1], page: 2, later_pages: "drop" },
        ],
    },
    copy_positions: {
        valid: [],
        invalid: [
            { performers: [1], page: 2 },
            { performers: [1], page: 2, from: "previous_page" },
            { performers: [1], page: 2, from: { page: "2" } },
            { performers: [1], page: 2, from: { page: 3, count: 1 } },
        ],
    },
    // Holds need a show with a running timeline: their valid calls are in holds.test.ts
    set_hold: {
        valid: [],
        invalid: [
            {},
            { performers: [1] },
            { performers: [1], when: { page: 2 }, style: "march" },
            { performers: [1], when: { pages: [] } },
            { performers: [1], when: { pages: [2, 2] } },
            { performers: [1], when: { page: 2, counts: { from: 0, to: 4 } } },
            { performers: [1], when: { page: 2, count: 3 } },
            { performers: "everyone", when: { page: 2 } },
        ],
    },
    set_hold_style: {
        valid: [],
        invalid: [
            { performers: [1], when: { page: 2 } },
            { performers: [1], when: { pages: [2] }, style: "stand" },
            { performers: [1], when: { page: 2, count: 0 }, style: "stand" },
        ],
    },
    set_hold_end: {
        valid: [],
        invalid: [
            { performers: [1], from: { beat: 9 } },
            { performers: [1, 1], from: { beat: 9 }, to: { beat: 5 } },
            { performers: [1], from: { beat: -1 }, to: { beat: 5 } },
        ],
    },
    split_hold: {
        valid: [],
        invalid: [
            { performers: [1] },
            { performers: [1, 1], at: { beat: 5 } },
            { performers: [1], at: { beat: -1 } },
        ],
    },
    define_as_shown: {
        valid: [],
        invalid: [
            { performers: [1] },
            { performers: [1], when: { start_beat: 0, end_beat: 4 } },
        ],
    },
    unset_keyframes: {
        valid: [],
        invalid: [
            { performers: [1], when: { page: 2 }, later_pages: "drop" },
            { performers: [1], when: { pages: [2] } },
        ],
    },
    split_page: {
        valid: [],
        invalid: [
            {},
            { page: 2 },
            { page: 2, at_count: 0 },
            { page: "2", at_count: 3 },
        ],
    },
    // Structure edits need a show with pages: their valid calls are in structure.test.ts
    split_move: {
        valid: [],
        invalid: [
            {},
            { performer: 1 },
            { performer: 1, at: { page: 2 } },
            { performer: 1, at: { page: 2, count: 0 } },
            { performer: 1, at: { page: 2, count: 2.5 } },
            { performers: [1], at: { page: 2, count: 2 } },
        ],
    },
    merge_move_into_page: {
        valid: [],
        invalid: [
            {},
            { performer: 1, at: { page: 2, count: 0 } },
            { performer: "1", at: { page: 2, count: 2 } },
            { performer: 1, at: { beat: 4 } },
            { move: 1 },
            { move: 1, into: 2, performer: 1 },
        ],
    },
    set_tempo: {
        valid: [],
        invalid: [
            {},
            { range: { first_page: 2, last_page: 3 } },
            { range: { first_page: 2, last_page: 3 }, bpm: 10 },
            { range: { first_page: 2, last_page: 3 }, bpm: 120, to_bpm: 900 },
            { range: { first_page: 2 }, bpm: 120 },
            { range: { first_measure: 1, last_page: 3 }, bpm: 120 },
            { range: { first_measure: 1.5, last_measure: 2 }, bpm: 120 },
            { range: { start_beat: 1, end_beat: 9 }, bpm: 120 },
        ],
    },
    // Time signatures need a show with counts: their valid calls are in setTimeSignature.test.ts
    set_time_signature: {
        valid: [],
        invalid: [
            {},
            { measure: 1 },
            { measure: 1.5, time_signature: "3/4" },
            { measure: 1, time_signature: "7/5" },
            { measure: 1, time_signature: "five four" },
            { measure: 1, time_signature: "7/8", grouping: "2+2" },
            { measure: 1, time_signature: "3/4", only_this_measure: "yes" },
        ],
    },
    // Music edits need a show with counts: their valid calls are in musicEdits.test.ts
    insert_counts: {
        valid: [],
        invalid: [
            {},
            { at: { measure: 1, count: 1 }, drill: "adjust" },
            { at: { measure: 1 }, counts: 2, drill: "shift" },
            { at: { measure: 1, count: 0 }, drill: "shift" },
        ],
    },
    delete_counts: {
        valid: [],
        invalid: [
            { drill: "shift" },
            {
                range: { start: { measure: 1, count: 1 } },
                measure: 1,
                drill: "shift",
            },
            { measure: 1, drill: "hold" },
        ],
    },
    edit_measure: {
        valid: [],
        invalid: [
            { measure: 1 },
            { measure: 1, rehearsal_mark: "   " },
            { measure: 1, rehearsal_mark: "A", move_mark_to: 2 },
        ],
    },
    set_held_counts: {
        valid: [],
        invalid: [
            { counts: [], held: true },
            { counts: [{ measure: 1, count: 1 }], held: false, seconds: 2 },
            { counts: [{ measure: 1, count: 1 }], held: true, seconds: 601 },
        ],
    },
    set_audio_offset: {
        valid: [{ seconds: 1.25 }, { seconds: -0.5 }],
        invalid: [{}, { seconds: "1.25" }, { seconds: 4000 }],
    },
    // Prop edits need props: their valid calls are in editProps.test.ts
    edit_props: {
        valid: [],
        invalid: [
            {},
            { props: [] },
            { props: [1] },
            { props: [1, 1], locked: true },
            { props: [1], surface: "lava" },
            { props: [1], outline: { width_m: 2 } },
            { props: [1], outline: { at: { beat: 1 }, width_m: -1 } },
        ],
    },
    add_props: {
        valid: [
            {
                props: [
                    {
                        outline: "rectangle",
                        position: { x_steps: 0, y_steps: 20 },
                        width_m: 3,
                        depth_m: 1.5,
                        height_m: 0.4,
                        surface: "platform",
                        name: "Riser",
                        color: "#336699",
                    },
                ],
            },
            {
                props: [
                    {
                        outline: "circle",
                        position: { x_steps: -4, y_steps: 12 },
                        width_m: 2,
                    },
                ],
            },
        ],
        invalid: [
            {},
            { props: [] },
            { props: [{ outline: "star" }] },
            {
                props: [
                    {
                        position: { x_steps: 0, y_steps: 10 },
                        width_m: 0,
                        depth_m: 1,
                    },
                ],
            },
            {
                props: [
                    {
                        outline: "rectangle",
                        position: { x_steps: 0, y_steps: 10 },
                        width_m: 2,
                    },
                ],
            },
            {
                props: [
                    {
                        outline: "polygon",
                        points: [
                            { x_steps: 0, y_steps: 0 },
                            { x_steps: 4, y_steps: 0 },
                        ],
                    },
                ],
            },
            {
                props: [
                    {
                        outline: "arc",
                        points: [
                            { x_steps: 0, y_steps: 10 },
                            { x_steps: 2, y_steps: 14 },
                            { x_steps: 4, y_steps: 10 },
                            { x_steps: 6, y_steps: 10 },
                        ],
                    },
                ],
            },
            {
                props: [
                    {
                        position: { x_steps: 0, y_steps: 10 },
                        width_m: 2,
                        depth_m: 1,
                        color: "red",
                    },
                ],
            },
            { props: [{ outline: "rectangle" }], extra: true },
        ],
    },
    add_pit_equipment: {
        valid: [
            {
                equipment: [
                    {
                        model: "pit/marimba-4.3",
                        position: { x_steps: 0, y_steps: -4 },
                    },
                    {
                        model: "pit/conductor-podium",
                        position: { x_steps: 0, y_steps: -10 },
                    },
                ],
            },
        ],
        invalid: [
            {},
            { equipment: [] },
            {
                equipment: [
                    {
                        model: "pit/amp-guitar",
                        position: { x_steps: 0, y_steps: -4 },
                    },
                ],
            },
            {
                equipment: [
                    {
                        model: "pit/marimba-4.3",
                        position: { x_steps: 0 },
                    },
                ],
            },
            {
                equipment: [
                    {
                        model: "pit/marimba-4.3",
                        position: { x_steps: 0, y_steps: -4 },
                        rotation_degrees: 999,
                    },
                ],
            },
            {
                equipment: [
                    {
                        model: "pit/marimba-4.3",
                        position: { x_steps: 0, y_steps: -4 },
                    },
                ],
                extra: true,
            },
        ],
    },
    edit_marchers: {
        // Needs marchers or tags, which this show hasn't: marcherEdits.test.tsx
        valid: [],
        invalid: [
            {},
            { marchers: [] },
            { marchers: [{ name: "Ada" }] },
            { marchers: [{ id: 1, section: "Kazoo" }] },
            { marchers: [{ id: 1, drill_prefix: "" }] },
            { marchers: [{ id: 1, drill_number: 0 }] },
            { marchers: [{ id: 1 }, { id: 1, name: "Ada" }] },
            { marchers: [{ id: 1, color: "red" }] },
        ],
    },
    tag_marchers: {
        // Needs marchers or tags, which this show hasn't: marcherEdits.test.tsx
        valid: [],
        invalid: [
            {},
            { new_tag: "Rifles" },
            { new_tag: "", add: [1] },
            { tag: 1 },
            { tag: 1, new_tag: "Rifles", add: [1] },
            { new_tag: "Rifles", add: [1], remove: [2] },
            { tag: 1, add: [1], remove: [1] },
            { tag: 1, add: [] },
        ],
    },
    edit_tags: {
        // Needs marchers or tags, which this show hasn't: marcherEdits.test.tsx
        valid: [],
        invalid: [
            {},
            { rename: [{ tag: 1, name: " " }] },
            { delete: [] },
            { rename: [{ tag: 1, name: "a" }], delete: [1] },
            { delete: [1, 1] },
        ],
    },
    add_marchers: {
        valid: [
            { marchers: [{ section: "Trumpet", count: 4 }] },
            {
                marchers: [
                    {
                        section: "Flute",
                        count: 2,
                        drill_prefix: "FL",
                        start_number: 5,
                    },
                    {
                        section: "Drum Major",
                        name: "Jordan",
                        year: "Senior",
                        notes: "Head DM",
                    },
                ],
            },
        ],
        invalid: [
            {},
            { marchers: [] },
            { marchers: [{ section: "Kazoo" }] },
            { marchers: [{ section: "Trumpet", count: 0 }] },
            { marchers: [{ section: "Trumpet", count: 101 }] },
            { marchers: [{ section: "Trumpet", count: 1.5 }] },
            { marchers: [{ section: "Trumpet", drill_prefix: "" }] },
            { marchers: [{ section: "Trumpet", start_number: 0 }] },
            {
                marchers: [{ section: "Trumpet", count: 2, name: "Same Name" }],
            },
            {
                marchers: [
                    {
                        section: "Trumpet",
                        count: 2,
                        position: { x_steps: 0, y_steps: 10 },
                    },
                ],
            },
            {
                marchers: [
                    {
                        section: "Trumpet",
                        position: { x_steps: 0 },
                    },
                ],
            },
            { marchers: [{ section: "Trumpet" }], extra: true },
        ],
    },
    // Cue edits need a show with pages: their valid calls are in cues.test.ts
    set_equipment: {
        valid: [],
        invalid: [
            {},
            { performers: [1], equipment: "rifle" },
            { performers: [1], equipment: "banjo", at: { beat: 3 } },
            { performers: [], equipment: "rifle", at: { beat: 3 } },
            { performers: [1, 1], equipment: "rifle", at: { beat: 3 } },
            { performers: [1], equipment: "rifle", at: { page: 2 } },
            { performers: [1], equipment: "rifle", at: { beat: -1 } },
            { performers: [1], equipment: "rifle", at: { beat: 3 }, length: 0 },
        ],
    },
    set_facing: {
        valid: [],
        invalid: [
            {},
            { performers: [1], facing: "north", at: { beat: 3 } },
            { performers: [1], facing: "back", at: { beat: 3, page: 2 } },
            {
                performers: [1],
                facing: "back",
                at: { beat: 3 },
                turn_counts: -1,
            },
        ],
    },
    set_visible: {
        valid: [],
        invalid: [
            {},
            { performers: [1], visible: "no", at: { beat: 3 } },
            { performers: [1], at: { beat: 3 } },
        ],
    },
    edit_cue: {
        valid: [],
        invalid: [
            {},
            { cue: 1 },
            { cue: 1, length: 0 },
            { cue: 1, facing: "north" },
            { cue: 1, add_performers: [] },
            { cue: 1, color: "red" },
        ],
    },
    delete_cues: {
        valid: [],
        invalid: [{}, { cues: [] }, { cues: [1, 1] }, { cues: ["1"] }],
    },
    edit_pages: {
        valid: [],
        invalid: [
            {},
            { pages: [] },
            { pages: [2] },
            { pages: [2, 2], subset: true },
            { pages: [2], subset: "yes" },
            { pages: [2], notes: 123 },
            { pages: [2], subset: true, extra: true },
        ],
    },
    move_page_flag: {
        valid: [],
        invalid: [
            {},
            { page: 2 },
            { page: 2, by_counts: 2, counts: 10 },
            { page: 2, counts: 0 },
            { page: 2, by_counts: 1.5 },
            { page: "2", by_counts: 2 },
        ],
    },
    split_marchers_out: {
        valid: [],
        invalid: [
            {},
            { move: 1 },
            { move: 1, performers: [] },
            { move: 1, performers: [1, 1] },
            { move: 0, performers: [1] },
        ],
    },
    retime_move: {
        valid: [],
        invalid: [
            {},
            { move: 1 },
            { move: 1, by_counts: 2, start: { beat: 5 } },
            { move: 1, by_counts: 1.5 },
            { move: 1, end: { beat: -1 } },
            { move: 0, by_counts: 2 },
        ],
    },
    rename_move: {
        valid: [],
        invalid: [
            {},
            { move: 1 },
            { move: 0, name: "Opener" },
            { move: 1, name: 42 },
            { move: 1, name: "Opener", extra: true },
        ],
    },
    set_venue: {
        valid: [
            { crowd: false },
            { venue: "college", lighting: "night", tuba: "sousaphone" },
        ],
        invalid: [
            {},
            { venue: "moon" },
            { venue: "gym", lighting: "night" },
            { venue: "hs", field_lines: "stadium" },
            { venue: "arena", end_zones: { text: "HOME" } },
            { crowd_colors: { home: "red" } },
            { band_uniform: "not a uniform" },
            { uniform_mode: "jackets-off" },
        ],
    },
};

describe("the command registry", () => {
    plainIt(
        "has unique ids and tool names, and names only real actions",
        () => {
            expect(new Set(COMMANDS.map((c) => c.id)).size).toBe(
                COMMANDS.length,
            );
            const names = agentCommands().map((c) => c.forAgents!.name);
            expect(new Set(names).size).toBe(names.length);
            for (const name of names) expect(name).toMatch(/^[a-z][a-z0-9_]*$/);
            for (const command of COMMANDS)
                if (command.actionId)
                    expect(ACTIONS).toHaveProperty(command.actionId);
        },
    );

    plainIt("lists only flagged commands, in registry order", () => {
        expect(agentTools().map((t) => t.name)).toEqual([
            "swap_marchers",
            "configure_field",
            "add_pages",
            "split_page",
            "split_move",
            "merge_move_into_page",
            "set_tempo",
            "set_time_signature",
            "insert_counts",
            "delete_counts",
            "edit_measure",
            "set_held_counts",
            "set_audio_offset",
            "arrange_performers",
            "move_performers",
            "place_performers",
            "clear_positions",
            "copy_positions",
            "set_equipment",
            "set_facing",
            "set_visible",
            "edit_cue",
            "delete_cues",
            "set_hold",
            "set_hold_style",
            "set_hold_end",
            "split_hold",
            "define_as_shown",
            "unset_keyframes",
            "edit_props",
            "add_props",
            "add_pit_equipment",
            "add_marchers",
            "edit_marchers",
            "tag_marchers",
            "edit_tags",
            "place_shape",
            "edit_shape",
            "ungroup_shape",
            "set_path",
            "remove_path",
            "set_follow",
            "set_marcher_order",
            "edit_pages",
            "move_page_flag",
            "split_marchers_out",
            "retime_move",
            "rename_move",
            "set_venue",
        ]);
        // Swap says where with `when`, a page or the person's time selection as read (#1600)
        // Ids as agents give them, and `when` required for agents (council plan 2026-12-11)
        expect(agentToolOf(swapMarchersCommand)!.inputSchema).toMatchObject({
            properties: {
                marchers: {
                    items: { type: "string", pattern: "^m_([1-9][0-9]*)$" },
                },
            },
            required: ["show", "marchers", "when"],
        });
    });

    plainIt(
        'says what drill\'s "N-to-5" spacing is on every spacing parameter',
        () => {
            // A model read "4-to-the-5" as 4 steps (#1659's eval); it is 2 of 8-to-5
            const found: string[] = [];
            const visit = (node: unknown, path: string) => {
                if (Array.isArray(node))
                    return node.forEach((n, i) => visit(n, `${path}.${i}`));
                if (!node || typeof node !== "object") return;
                for (const [key, value] of Object.entries(node)) {
                    if (
                        /^(spacing|depth)_steps$/.test(key) &&
                        value &&
                        typeof value === "object" &&
                        "description" in value
                    ) {
                        found.push(`${path}.${key}`);
                        expect(
                            (value as { description: string }).description,
                            `${path}.${key}`,
                        ).toContain(N_TO_5_HINT);
                    }
                    visit(value, `${path}.${key}`);
                }
            };
            for (const tool of agentTools()) visit(tool.inputSchema, tool.name);
            // place_shape's circle and box, and set_follow, at least
            expect(found.length).toBeGreaterThanOrEqual(4);
            expect(found.some((p) => p.startsWith("set_follow."))).toBe(true);
            expect(N_TO_5_HINT).toContain("4-to-5 is 2");
        },
    );

    plainIt(
        "gives every tool a title, a description, both schemas and its hints",
        () => {
            for (const tool of agentTools()) {
                expect(tool.title).not.toBe("");
                expect(tool.title).not.toMatch(/^commands\./);
                expect(tool.description).not.toMatch(/^commands\./);
                expect(tool.inputSchema).toMatchObject({
                    $schema: "https://json-schema.org/draft/2020-12/schema",
                    type: "object",
                    additionalProperties: false,
                });
                expect(tool.outputSchema).toMatchObject({ type: "object" });
                // Write tools aren't read-only; no tool reaches the outside world
                expect(tool.annotations.readOnlyHint).toBe(false);
                expect(tool.annotations.openWorldHint).toBe(false);
                expect(JSON.parse(JSON.stringify(tool))).toEqual(tool);
            }
            const field = agentToolOf(configureFieldCommand)!;
            // A write takes the open show's id first (ADR 0022 §4 "Which show"); the template,
            // settings and lines are each optional, at least one checked when it runs
            expect(field.inputSchema).toMatchObject({ required: ["show"] });
            expect(field.annotations).toMatchObject({
                destructiveHint: true,
                idempotentHint: true,
            });
        },
    );

    plainIt(
        "an id list parameter is required in its schema, with its length",
        () => {
            expect(
                z.toJSONSchema(swapMarchersCommand.params, {
                    target: "draft-2020-12",
                    io: "input",
                }),
            ).toMatchObject({
                required: ["marchers"],
                properties: {
                    marchers: { type: "array", minItems: 2, maxItems: 2 },
                },
            });
        },
    );

    plainIt("says in the description when a tool is Expert-only", () => {
        const tool = agentToolOf({
            ...configureFieldCommand,
            expertOnly: true,
        })!;
        expect(tool.description).toMatch(/Expert mode/);
    });

    plainIt("has examples for every agent tool", () => {
        expect(Object.keys(EXAMPLES).sort()).toEqual(
            agentTools()
                .map((t) => t.name)
                .sort(),
        );
    });
});

describeDbTests("every agent tool's results", (it) => {
    it("are JSON-safe and match the advertised output schema, valid or not", async ({
        db,
    }) => {
        for (const command of agentCommands()) {
            const { valid, invalid } = EXAMPLES[command.forAgents!.name]!;
            const run = (params: unknown) =>
                runCommand(command, params, {
                    surface: "agent",
                    db,
                    dryRun: true,
                });
            // What the agent gets is the result encoded at the agent boundary (`agentResult`)
            for (const params of valid) {
                const { result, committed } = await run(params);
                expect(result.ok, JSON.stringify(result)).toBe(true);
                expect(committed).toBe(false);
                const forAgent = agentResult(result, command.params);
                expect(advertisedResult.safeParse(forAgent).success).toBe(true);
                expect(JSON.parse(JSON.stringify(forAgent))).toEqual(forAgent);
            }
            for (const params of invalid) {
                const { result } = await run(params);
                expect(result).toMatchObject({
                    ok: false,
                    code: "invalid_params",
                });
                expect(REFUSAL_CODES).toContain(!result.ok && result.code);
                expect(!result.ok && result.reason).not.toBe("");
                expect(
                    advertisedResult.safeParse(
                        agentResult(result, command.params),
                    ).success,
                ).toBe(true);
            }
        }
    });
});
