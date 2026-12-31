import { hasUpdater, isWebBuild } from "@/utilities/webBuild";
/**
 * Where an action's key works. `canvas` keys beat `global` ones on the same key; `fieldEdit` keys
 * work only in the Edit field mode (#824), whose handlers exist only while it's on, and beat both
 * there. A `fieldEdit` key may reuse a `canvas` key (Delete, H, R, the arrows) but not a global one.
 * `tempo` keys work only while editing music (tempo mode), and may reuse a `canvas` key too, as
 * tempo mode turns the canvas's keys off. `cueLane` keys work only on a focused cue in a cue lane
 * (`CUE_LANE_KEY_ATTRIBUTE`) and beat every other key there, so they may reuse any key: the field's
 * Alt+arrows nudge marchers everywhere else (#1493). Settings and the Shortcuts dialog say where
 * (`SCOPE_NOTE_KEYS`).
 */
export type ActionScope =
    | "global"
    | "canvas"
    | "fieldEdit"
    | "tempo"
    | "cueLane";

/** The note Settings and the Shortcuts dialog show by the keys of a scope that works in one place */
export const SCOPE_NOTE_KEYS: Partial<Record<ActionScope, string>> = {
    tempo: "settings.shortcuts.where.tempo",
    cueLane: "settings.shortcuts.where.cueLane",
};

/** Marks a cue lane's focusable cue, whose keys are the `cueLane` scope's (#1493) */
export const CUE_LANE_KEY_ATTRIBUTE = "data-cue-lane-key";
export type ActionCategory =
    | "file"
    | "edit"
    | "navigation"
    | "playback"
    | "batchEdit"
    | "movement"
    | "alignment"
    | "ui"
    | "cursor"
    | "select"
    | "shape"
    | "path"
    | "timeline"
    | "field";
export type ActionArgs = Readonly<Record<string, string | number | boolean>>;

/**
 * A number an action asks for before it runs (#354, spec #344 "The command bar"). Chosen from the
 * palette, an action that declares params docks the command bar and asks them one at a time,
 * then runs with the answers in its `args`, by `key`. The Shape branch asks its kinds' params the
 * same way through the palette tree.
 */
export interface ActionParam {
    /** Stable for the action: the answer's key in `args` */
    readonly key: string;
    /** i18n key of what it asks, e.g. "actions.timeline.pageCounts" */
    readonly labelKey: string;
    /** Counts are whole numbers; steps take halves ("2½"); degrees any number */
    readonly unit: "count" | "steps" | "degrees";
    /** The answer the bar starts from */
    readonly default?: number;
    readonly range?: { readonly min?: number; readonly max?: number };
}

export interface ActionDefinition {
    /** i18n key, e.g. "actions.alignment.lockX" */
    labelKey: string;
    /** i18n key of extra space-separated search words for the command palette, e.g. "print pdf" */
    keywordsKey?: string;
    /** i18n key appended in parentheses, e.g. "(fine)" */
    labelSuffixKey?: string;
    /** The label names a page state or a hold command, filled from `holdTerms` */
    labelHoldTerms?: true;
    /** i18n key of the `{item}` the label names, e.g. "cues.item.trumpet" in "Equipment: {item}" */
    labelItemKey?: string;
    toggleOnKey?: string;
    toggleOffKey?: string;
    category: ActionCategory;
    scope: ActionScope;
    /**
     * Binding strings, see bindings.ts. Empty = unbound. The first binding is the one shown in tooltips.
     * Legacy Ctrl shortcuts also list "Control+…" so Ctrl keeps working alongside Cmd on macOS.
     */
    defaultBindings: readonly string[];
    allowInInputs?: boolean;
    allowInModals?: boolean;
    /**
     * Left out of the command palette. Every action with a default shortcut is listed (#411)
     * unless it can't work without its key held, or the palette reaches it another way; the
     * definitions test lists those with why.
     */
    hiddenFromPalette?: boolean;
    /**
     * Turned off in Basic mode (UI-19), so left out of the command palette and the Shortcuts
     * dialog there. The app menu marks its own items the same way (`menuActions.ts`).
     */
    expertOnly?: boolean;
    /** A held key runs the action once, not again on each repeat (for toggles) */
    ignoreRepeat?: boolean;
    /**
     * Only changes what's on screen around the show (a zoom, a panel, a tab), so running it leaves
     * a held preview frame where it is, as the transport does (`useTimelineActionEffects`). Every
     * other action puts the field back on the playhead first, so edits start from what they change.
     */
    leavesPreviewFrame?: boolean;
    args?: ActionArgs;
    /** Joins `args` when the action is run from the command palette, which has no key to let go */
    paletteArgs?: ActionArgs;
    /** Asked in the command bar when chosen from the palette; the answers join `args` */
    params?: readonly ActionParam[];
}

export type NudgeDirection = "up" | "down" | "left" | "right";
/** "one" is exactly one step, for the touch Move pad (no binding uses it). */
export type NudgeStep = "grid" | "quarter" | "tenth" | "one" | "four";
export interface NudgeArgs {
    direction: NudgeDirection;
    step: NudgeStep;
    snap: boolean;
}

const NUDGE_KEYS = {
    Up: { direction: "up", arrow: "ArrowUp" },
    Down: { direction: "down", arrow: "ArrowDown" },
    Left: { direction: "left", arrow: "ArrowLeft" },
    Right: { direction: "right", arrow: "ArrowRight" },
} as const;

const NUDGE_VARIANTS = {
    "": {
        step: "grid",
        snap: true,
        suffix: undefined,
        bindings: (a: string) => [a],
    },
    Free: {
        step: "grid",
        snap: false,
        suffix: "actions.movement.variants.free",
        bindings: (a: string) => [`Alt+${a}`],
    },
    Fine: {
        step: "quarter",
        snap: false,
        suffix: "actions.movement.variants.fine",
        bindings: (a: string) => [`Shift+${a}`, `Alt+Shift+${a}`],
    },
    Coarse: {
        step: "four",
        snap: true,
        suffix: "actions.movement.variants.coarse",
        bindings: (a: string) => [`$mod+${a}`],
    },
    CoarseFree: {
        step: "four",
        snap: false,
        suffix: "actions.movement.variants.coarseFree",
        bindings: (a: string) => [`$mod+Alt+${a}`],
    },
    Tenth: {
        step: "tenth",
        snap: false,
        suffix: "actions.movement.variants.tenth",
        bindings: (a: string) => [`$mod+Shift+${a}`, `$mod+Alt+Shift+${a}`],
    },
} as const;

type NudgeActionId =
    `moveSelectedMarchers${keyof typeof NUDGE_KEYS}${keyof typeof NUDGE_VARIANTS}`;

function buildNudgeActions(): Record<NudgeActionId, ActionDefinition> {
    const result = {} as Record<NudgeActionId, ActionDefinition>;
    for (const [dirName, dir] of Object.entries(NUDGE_KEYS)) {
        for (const [variantName, variant] of Object.entries(NUDGE_VARIANTS)) {
            const id =
                `moveSelectedMarchers${dirName}${variantName}` as NudgeActionId;
            result[id] = {
                labelKey: `actions.movement.move${dirName}`,
                labelSuffixKey: variant.suffix,
                category: "movement",
                scope: "canvas",
                defaultBindings: variant.bindings(dir.arrow),
                args: {
                    direction: dir.direction,
                    step: variant.step,
                    snap: variant.snap,
                },
            };
        }
    }
    return result;
}

/**
 * The Equipment catalog's items (core's `equipmentCatalog`, fork #992), by key: `trumpet` is
 * `builtin:equipment.trumpet`. The definitions test checks they match the catalog.
 */
export const EQUIPMENT_ITEM_KEYS = [
    "flag",
    "swingFlag",
    "doubleSwingFlag",
    "rifle",
    "sabre",
    "trumpet",
    "mellophone",
    "baritone",
    "euphonium",
    "trombone",
    "bassTrombone",
    "tuba",
    "sousaphone",
    "piccolo",
    "flute",
    "clarinet",
    "bassClarinet",
    "sopranoSax",
    "altoSax",
    "tenorSax",
    "bariSax",
    "snare",
    "tenors",
    "bassDrum",
    "cymbals",
] as const;
export type EquipmentItemKey = (typeof EQUIPMENT_ITEM_KEYS)[number];
export const EQUIPMENT_FAMILY_KEYS = [
    "guard",
    "brass",
    "woodwinds",
    "drums",
] as const;
type EquipmentFamilyKey = (typeof EQUIPMENT_FAMILY_KEYS)[number];

const capitalize = <S extends string>(s: S) =>
    (s.charAt(0).toUpperCase() + s.slice(1)) as Capitalize<S>;

type EquipmentActionId =
    | `equipment${Capitalize<EquipmentItemKey>}`
    | "equipmentUsual"
    | "equipmentNone"
    | `selectHolding${Capitalize<EquipmentItemKey>}`
    | `selectHoldingFamily${Capitalize<EquipmentFamilyKey>}`
    | "selectHoldingNone";

/** The Equipment action that sets `key` (an item, `usual` or `none`). */
export const equipmentActionOf = (
    key: EquipmentItemKey | "usual" | "none",
): ActionId => `equipment${capitalize(key)}`;
/** The action that selects who holds `key` (an item or `none`) at the playhead. */
export const selectHoldingActionOf = (
    key: EquipmentItemKey | "none",
): ActionId => `selectHolding${capitalize(key)}`;
/** The action that selects who holds anything of `family` at the playhead. */
export const selectFamilyActionOf = (family: EquipmentFamilyKey): ActionId =>
    `selectHoldingFamily${capitalize(family)}`;

/**
 * Equipment cues (ADR 0015 D-3, D-6; fork #992): what the selected performers hold from the
 * paused playhead on, as one lasting cue that stores them (D-4), one action per catalog item, plus
 * their own instrument (the section default) and nothing. And selecting whoever holds an item, or
 * anything of a family, at the playhead, whatever their section (D-4, #377's `#rifles`). The field
 * menu's Equipment submenu runs these. Unbound
 */
function buildEquipmentActions(): Record<EquipmentActionId, ActionDefinition> {
    const set = (args: ActionArgs, extra: Partial<ActionDefinition>) =>
        ({
            labelKey: "actions.cues.setEquipment",
            keywordsKey: "actions.cues.equipmentKeywords",
            category: "batchEdit",
            scope: "canvas",
            defaultBindings: [],
            args,
            ...extra,
        }) satisfies ActionDefinition;
    const select = (args: ActionArgs, extra: Partial<ActionDefinition>) =>
        ({
            labelKey: "actions.cues.selectHolding",
            keywordsKey: "actions.cues.selectHoldingKeywords",
            category: "select",
            scope: "canvas",
            defaultBindings: [],
            args,
            ...extra,
        }) satisfies ActionDefinition;
    const result = {
        equipmentUsual: set(
            { equipment: "usual" },
            { labelKey: "actions.cues.equipmentUsual" },
        ),
        equipmentNone: set(
            { equipment: "none" },
            { labelKey: "actions.cues.equipmentNone" },
        ),
        selectHoldingNone: select(
            { holds: "none" },
            { labelKey: "actions.cues.selectHoldingNone" },
        ),
    } as Record<EquipmentActionId, ActionDefinition>;
    for (const key of EQUIPMENT_ITEM_KEYS) {
        result[`equipment${capitalize(key)}`] = set(
            { equipment: key },
            { labelItemKey: `cues.item.${key}` },
        );
        result[`selectHolding${capitalize(key)}`] = select(
            { holds: key },
            { labelItemKey: `cues.plural.${key}` },
        );
    }
    for (const family of EQUIPMENT_FAMILY_KEYS)
        result[`selectHoldingFamily${capitalize(family)}`] = select(
            { family },
            { labelKey: `actions.cues.selectHoldingFamily.${family}` },
        );
    return result;
}

/**
 * The cue library's Position values (core's `CUE_LIBRARY`, fork #1297), by key: `rifle.rightFlat`
 * is `builtin:rifle.rightFlat`. The definitions test checks they match the library.
 */
export const POSITION_KEYS = [
    "horn.up",
    "horn.down",
    "horn.trail",
    "battery.playing",
    "battery.sticksIn",
    "battery.sticksDown",
    "flag.carry",
    "flag.rightShoulder",
    "flag.leftShoulder",
    "flag.frontAngle",
    "flag.backAngle",
    "flag.rightAngle",
    "flag.leftAngle",
    "flag.flatRight",
    "flag.flatLeft",
    "flag.slam",
    "flag.dropSpin",
    "flag.pop",
    "flag.toss",
    "flag.doubleTime",
    "flag.cone",
    "flag.carve",
    "flag.flutter",
    "flag.toss45",
    "flag.overheadFlat",
    "flag.parallelToss",
    "rifle.rightFlat",
    "rifle.leftFlat",
    "rifle.vertical",
    "rifle.dropSpin",
    "rifle.toss",
    "rifle.rightShoulder",
    "rifle.leftSpin",
    "rifle.doubleTime",
    "rifle.leftDoubleTime",
    "rifle.overheadFlat",
    "rifle.flourish",
    "rifle.parallelToss",
    "sabre.rightFlat",
    "sabre.leftFlat",
    "sabre.vertical",
    "sabre.dropSpin",
    "sabre.leftSpin",
    "sabre.flourish",
    "sabre.toss",
    "sabre.bladeToss",
    "swing.down45",
    "swing.up45",
    "swing.side",
    "swing.high",
    "swing.circle",
    "swing.reverseCircle",
    "swing.lowSweep",
    "swing.overTop",
    "swing.toss",
] as const;
export type PositionKey = (typeof POSITION_KEYS)[number];

/**
 * The most each numbered toss's number may be, as the library's `turns` setting has it (the
 * definitions test checks them): what the command bar asks a new toss's number within.
 */
export const POSITION_TOSS_MAX: Partial<Record<PositionKey, number>> = {
    "flag.toss": 4,
    "flag.toss45": 4,
    "flag.parallelToss": 3,
    "rifle.toss": 10,
    "rifle.parallelToss": 3,
    "sabre.toss": 10,
    "sabre.bladeToss": 3,
    "swing.toss": 2,
};

type PositionActionIdOf<K extends string> =
    K extends `${infer Piece}.${infer Name}`
        ? `position${Capitalize<Piece>}${Capitalize<Name>}`
        : never;
type PositionActionId = PositionActionIdOf<PositionKey>;

/** The action that sets the Position value `key` for the selection from the playhead. */
export const positionActionOf = (key: PositionKey): ActionId => {
    const [piece, name] = key.split(".") as [string, string];
    return `position${capitalize(piece)}${capitalize(name)}` as PositionActionId;
};

/**
 * Position cues (ADR 0015 D-3; fork #1297): how the selected performers hold what they hold from
 * the paused playhead on. One action per library value: a position is a lasting cue, a spin or a
 * toss a momentary one. A numbered toss asks its number first, and starts at the length that
 * number takes at the tempo there. Each is listed only while it fits what someone selected holds
 * (the handlers). The field menu's Position submenu runs these. Unbound
 */
function buildPositionActions(): Record<PositionActionId, ActionDefinition> {
    const result = {} as Record<PositionActionId, ActionDefinition>;
    for (const key of POSITION_KEYS) {
        const max = POSITION_TOSS_MAX[key];
        result[positionActionOf(key) as PositionActionId] = {
            labelKey: "actions.cues.setPosition",
            labelItemKey: `cues.positionFull.${key}`,
            keywordsKey: "actions.cues.positionKeywords",
            category: "batchEdit",
            scope: "canvas",
            defaultBindings: [],
            args: { position: key },
            ...(max !== undefined && {
                params: [
                    {
                        key: "turns",
                        labelKey: "actions.cues.params.turns",
                        unit: "count",
                        default: 1,
                        range: { min: 1, max },
                    },
                ],
            }),
        };
    }
    return result;
}

/**
 * What the Lower body menu offers (`cues/lowerBody.ts`): standing, the dance positions, pliés,
 * lunges, bar lunges and kneels by the way they go, and ronds de jambe. Ways are the performer's
 * own: Left is to their left.
 */
export const LOWER_BODY_KEYS = [
    "stand",
    "position1",
    "position2",
    "position3",
    "position4",
    "position5",
    "position6",
    "demiPlie",
    "grandPlie",
    "lungeForward",
    "lungeForwardLeft",
    "lungeLeft",
    "lungeBackLeft",
    "lungeBack",
    "lungeBackRight",
    "lungeRight",
    "lungeForwardRight",
    "barLungeForward",
    "barLungeForwardLeft",
    "barLungeLeft",
    "barLungeBackLeft",
    "barLungeBack",
    "barLungeBackRight",
    "barLungeRight",
    "barLungeForwardRight",
    "kneelForward",
    "kneelForwardLeft",
    "kneelLeft",
    "kneelRight",
    "kneelForwardRight",
    "rondOut",
    "rondIn",
    "rondOutAir",
    "rondInAir",
] as const;
export type LowerBodyKey = (typeof LOWER_BODY_KEYS)[number];
type LowerBodyActionId = `lowerBody${Capitalize<LowerBodyKey>}`;

/** The action that sets the Lower body shape `key` for the selection from the playhead. */
export const lowerBodyActionOf = (key: LowerBodyKey): ActionId =>
    `lowerBody${capitalize(key)}` as LowerBodyActionId;

/**
 * Lower body cues: what the selected performers' legs do from the paused playhead on, one action
 * per shape. The field menu's Lower body submenu runs these. Unbound
 */
function buildLowerBodyActions(): Record<LowerBodyActionId, ActionDefinition> {
    const result = {} as Record<LowerBodyActionId, ActionDefinition>;
    for (const key of LOWER_BODY_KEYS)
        result[lowerBodyActionOf(key) as LowerBodyActionId] = {
            labelKey: "actions.cues.setLowerBody",
            labelItemKey: `cues.lowerBody.${key}`,
            keywordsKey: "actions.cues.lowerBodyKeywords",
            category: "batchEdit",
            scope: "canvas",
            defaultBindings: [],
            args: { lowerBody: key },
        };
    return result;
}

type FieldLineNudgeActionId =
    `fieldEditNudge${keyof typeof NUDGE_KEYS}${"" | "Fine"}`;

/**
 * The Edit field mode's arrows (#824): move the selected lines a step (X lines left and right, Y
 * lines up and down), or half a step with Shift (the Fine role, as for marchers)
 */
function buildFieldLineNudgeActions(): Record<
    FieldLineNudgeActionId,
    ActionDefinition
> {
    const result = {} as Record<FieldLineNudgeActionId, ActionDefinition>;
    for (const [dirName, dir] of Object.entries(NUDGE_KEYS))
        for (const fine of [false, true]) {
            const id =
                `fieldEditNudge${dirName}${fine ? "Fine" : ""}` as FieldLineNudgeActionId;
            result[id] = {
                labelKey: `actions.field.nudge${dirName}`,
                // Half a step, not the marchers' Fine (¼ step, no snap)
                labelSuffixKey: fine ? "actions.field.halfStep" : undefined,
                category: "field",
                scope: "fieldEdit",
                defaultBindings: [fine ? `Shift+${dir.arrow}` : dir.arrow],
                args: { direction: dir.direction, steps: fine ? 0.5 : 1 },
            };
        }
    return result;
}

const STATIC_ACTIONS = {
    // File
    launchLoadFileDialogue: {
        labelKey: "actions.file.loadDialogue",
        category: "file",
        scope: "global",
        // Electron binds this in the native menu; the web build has none.
        defaultBindings: isWebBuild ? ["$mod+O"] : [],
    },
    launchSaveFileDialogue: {
        labelKey: "actions.file.saveDialogue",
        category: "file",
        scope: "global",
        // Electron binds this in the native menu; the web build has none.
        defaultBindings: isWebBuild ? ["$mod+S"] : [],
    },
    // Working-copy saves (ADR 0018): write the show file now instead of a few seconds later.
    // On the web, Cmd/Ctrl+S downloads the show (above) and there are no working copies.
    saveNow: {
        labelKey: "actions.file.saveNow",
        category: "file",
        scope: "global",
        defaultBindings: isWebBuild ? [] : ["$mod+S"],
    },
    launchNewFileDialogue: {
        labelKey: "actions.file.newDialogue",
        category: "file",
        scope: "global",
        defaultBindings: [],
    },
    // Adds a drill from another app after the open show's last page (drillImport/AddDrillDialog)
    importDrillIntoShow: {
        labelKey: "actions.file.importDrill",
        category: "file",
        scope: "global",
        defaultBindings: [],
    },
    launchInsertAudioFileDialogue: {
        labelKey: "actions.file.insertAudio",
        category: "file",
        scope: "global",
        defaultBindings: [],
    },
    closeFile: {
        labelKey: "actions.file.closeFile",
        category: "file",
        scope: "global",
        defaultBindings: [],
    },
    openExportDialog: {
        labelKey: "actions.file.openExport",
        category: "file",
        scope: "global",
        defaultBindings: [],
        args: { tab: "mobile" },
    },
    exportCoordinateSheets: {
        labelKey: "actions.file.exportCoordinateSheets",
        keywordsKey: "actions.file.exportCoordinateSheetsKeywords",
        category: "file",
        scope: "global",
        defaultBindings: [],
        args: { tab: "coordinate-sheets" },
    },
    exportDrillCharts: {
        labelKey: "actions.file.exportDrillCharts",
        keywordsKey: "actions.file.exportDrillChartsKeywords",
        category: "file",
        scope: "global",
        defaultBindings: [],
        args: { tab: "drill-charts" },
    },
    exportVideo: {
        labelKey: "actions.file.exportVideo",
        keywordsKey: "actions.file.exportVideoKeywords",
        category: "file",
        scope: "global",
        defaultBindings: [],
        args: { tab: "video" },
    },
    exportToMobile: {
        labelKey: "actions.file.exportToMobile",
        keywordsKey: "actions.file.exportToMobileKeywords",
        category: "file",
        scope: "global",
        defaultBindings: [],
        args: { tab: "mobile" },
    },

    // Edit
    performUndo: {
        labelKey: "actions.edit.undo",
        category: "edit",
        scope: "global",
        defaultBindings: ["$mod+Z", "Control+Z"],
    },
    performRedo: {
        labelKey: "actions.edit.redo",
        category: "edit",
        scope: "global",
        defaultBindings: ["$mod+Shift+Z", "Control+Shift+Z"],
    },
    // The open show's recent steps, each marked as the person's or an agent's (ADR 0022 §2)
    showRecentChanges: {
        labelKey: "actions.edit.recentChanges",
        category: "edit",
        scope: "global",
        defaultBindings: [],
    },

    // Navigation and playback
    nextPage: {
        labelKey: "actions.navigation.nextPage",
        category: "navigation",
        scope: "global",
        defaultBindings: ["E"],
    },
    lastPage: {
        labelKey: "actions.navigation.lastPage",
        category: "navigation",
        scope: "global",
        defaultBindings: ["Alt+E", "End", "Alt+Shift+E"],
    },
    previousPage: {
        labelKey: "actions.navigation.previousPage",
        category: "navigation",
        scope: "global",
        defaultBindings: ["Q"],
    },
    firstPage: {
        labelKey: "actions.navigation.firstPage",
        category: "navigation",
        scope: "global",
        defaultBindings: ["Alt+Q", "Home", "Alt+Shift+Q"],
    },
    // Shift with Q and E steps the playhead a beat instead of a page; Alt (with or without Shift, as
    // the transport's buttons read it) goes to the start or end
    nextBeat: {
        labelKey: "actions.navigation.nextBeat",
        category: "navigation",
        scope: "global",
        defaultBindings: ["Shift+E"],
    },
    previousBeat: {
        labelKey: "actions.navigation.previousBeat",
        category: "navigation",
        scope: "global",
        defaultBindings: ["Shift+Q"],
    },
    playPause: {
        labelKey: "actions.playback.playPause",
        toggleOnKey: "actions.playback.play",
        toggleOffKey: "actions.playback.pause",
        category: "playback",
        scope: "canvas",
        defaultBindings: ["Space"],
        ignoreRepeat: true,
    },
    // Shift+Space plays on from the playhead (timeline mode); Space plays from the start flag
    playPage: {
        labelKey: "actions.playback.playPage",
        category: "playback",
        scope: "canvas",
        defaultBindings: ["Shift+Space"],
    },
    // UI-26: Alt+Space plays on from the start flag past the playhead (Expert timeline); Space
    // plays the window once
    playOn: {
        labelKey: "actions.playback.playOn",
        category: "playback",
        scope: "canvas",
        defaultBindings: ["Alt+Space"],
        expertOnly: true,
    },
    // UI-17: C turns looping on over the page being edited, or off (timeline mode)
    toggleLoop: {
        labelKey: "actions.playback.toggleLoop",
        category: "playback",
        scope: "canvas",
        defaultBindings: ["C"],
        expertOnly: true,
    },
    // Playback speed: held, ] plays at double the speed and [ at half, back on release (VLC and
    // mpv use the brackets for speed). Hidden from the palette, which can't hold a key
    holdFasterPlayback: {
        labelKey: "actions.playback.holdFaster",
        category: "playback",
        scope: "canvas",
        defaultBindings: ["BracketRight"],
        ignoreRepeat: true,
        hiddenFromPalette: true,
    },
    holdSlowerPlayback: {
        labelKey: "actions.playback.holdSlower",
        category: "playback",
        scope: "canvas",
        defaultBindings: ["BracketLeft"],
        ignoreRepeat: true,
        hiddenFromPalette: true,
    },
    nextPlaybackSpeed: {
        labelKey: "actions.playback.nextSpeed",
        keywordsKey: "actions.playback.speedKeywords",
        category: "playback",
        scope: "global",
        defaultBindings: [],
    },
    previousPlaybackSpeed: {
        labelKey: "actions.playback.previousSpeed",
        keywordsKey: "actions.playback.speedKeywords",
        category: "playback",
        scope: "global",
        defaultBindings: [],
    },
    resetPlaybackSpeed: {
        labelKey: "actions.playback.resetSpeed",
        keywordsKey: "actions.playback.speedKeywords",
        category: "playback",
        scope: "global",
        defaultBindings: [],
    },
    toggleMetronome: {
        labelKey: "actions.playback.toggleMetronome",
        category: "playback",
        scope: "global",
        // K first, the key tooltips show. Not ⌘M: macOS minimizes with it (fork #1492)
        defaultBindings: ["K", "Control+M"],
    },

    // Batch editing
    setAllMarchersToPreviousPage: {
        labelKey: "actions.batchEdit.clearThisPageAll",
        labelHoldTerms: true,
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["$mod+Shift+P", "Control+Shift+P"],
    },
    setSelectedMarchersToPreviousPage: {
        labelKey: "actions.batchEdit.clearThisPageSelected",
        labelHoldTerms: true,
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Shift+P"],
    },
    // #573: as Clear this page, but the later pages that showed the page's spot move back to the
    // page before instead of keeping where they were. Its handler names the pages ("Clear Page 3,
    // Pages 4–6 move back too"). Unbound
    setAllMarchersToPreviousPageAndFollowing: {
        labelKey: "actions.batchEdit.clearThisPageAllAndFollowing",
        labelHoldTerms: true,
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    setSelectedMarchersToPreviousPageAndFollowing: {
        labelKey: "actions.batchEdit.clearThisPageSelectedAndFollowing",
        labelHoldTerms: true,
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // Holds: the selected marchers on the current page box become Defined where they are shown
    // (the page box menu's entry and the inspector's button run this). Unbound
    timelineDefineAsShown: {
        labelKey: "actions.batchEdit.defineAsShown",
        labelHoldTerms: true,
        keywordsKey: "actions.batchEdit.holdKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // Holds (#472): the selected marchers on the current page box are Held where the previous
    // page leaves them, as the page box menu's entry. Ctrl+H for hold (owner, 2026-11-02), ⌃H on a
    // Mac, where the system's Hide takes ⌘H (fork #1491, #1492); plain H is the shape editor's
    // hide-marchers
    timelineHoldFromPrevious: {
        labelKey: "actions.batchEdit.holdFromPrevious",
        labelHoldTerms: true,
        keywordsKey: "actions.batchEdit.holdKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Control+H"],
    },
    // Holds, Expert (#476): the selected marchers are Held from the start flag to the playhead,
    // their moves inside the window taken out (holds review R8). Unbound
    timelineHoldOverWindow: {
        labelKey: "actions.batchEdit.holdOverWindow",
        labelHoldTerms: true,
        keywordsKey: "actions.batchEdit.holdKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // Hold style (ADR 0015 D-5, #775): what the selected marchers' feet do over the Held hold the
    // playhead is in, for the 3D View: the show setting, or the hold's own style. The inspector's
    // Hold style choice and the field menu run these. Unbound
    timelineHoldStyleDefault: {
        labelKey: "actions.batchEdit.holdStyleDefault",
        keywordsKey: "actions.batchEdit.holdStyleKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        args: { style: "default" },
    },
    timelineHoldStyleStand: {
        labelKey: "actions.batchEdit.holdStyleStand",
        keywordsKey: "actions.batchEdit.holdStyleKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        args: { style: "stand" },
    },
    timelineHoldStyleMarkTime: {
        labelKey: "actions.batchEdit.holdStyleMarkTime",
        keywordsKey: "actions.batchEdit.holdStyleKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        args: { style: "markTime" },
    },
    timelineHoldStyleHighMarkTime: {
        labelKey: "actions.batchEdit.holdStyleHighMarkTime",
        keywordsKey: "actions.batchEdit.holdStyleKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        args: { style: "highMarkTime" },
    },
    // The picked cue (the Equipment lane), else the one Equipment cue on the playhead's count:
    // change who it applies to (owner on #991), make it lasting or momentary, delete it. Unbound
    cueAddSelected: {
        labelKey: "actions.cues.addSelected",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    cueRemoveSelected: {
        labelKey: "actions.cues.removeSelected",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    cueMakeLasting: {
        labelKey: "actions.cues.makeLasting",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    cueMakeMomentary: {
        labelKey: "actions.cues.makeMomentary",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        params: [
            {
                key: "length",
                labelKey: "actions.cues.params.length",
                unit: "count",
                default: 8,
                range: { min: 1 },
            },
        ],
    },
    // The touch and keyboard way to move a cue: to the playhead's count (a drag in the lane is
    // the mouse way)
    cueMoveToPlayhead: {
        labelKey: "actions.cues.moveToPlayhead",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // Visible (fork #1245): the selection off the field, or back on, from the playhead. Unbound
    hideFromPlayhead: {
        labelKey: "actions.cues.hideFromPlayhead",
        keywordsKey: "actions.cues.visibleKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    showFromPlayhead: {
        labelKey: "actions.cues.showFromPlayhead",
        keywordsKey: "actions.cues.visibleKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    cueDelete: {
        labelKey: "actions.cues.delete",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // Shows or hides one of the timeline's lanes (`timeline/timelineLanes.ts`), as its entry in
    // the Lanes menu, the View menu and its eye button do. Unbound
    toggleMovesLane: {
        labelKey: "actions.cues.toggleMovesLane",
        keywordsKey: "actions.cues.laneKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    // Who shows an equipment icon after their drill number on the field (fork #992): the field
    // display bar's Equipment icons choice. Unbound
    equipmentIconsOff: {
        labelKey: "actions.cues.equipmentIconsOff",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
        args: { shown: "off" },
    },
    equipmentIconsChanged: {
        labelKey: "actions.cues.equipmentIconsChanged",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
        args: { shown: "changed" },
    },
    equipmentIconsEveryone: {
        labelKey: "actions.cues.equipmentIconsEveryone",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
        args: { shown: "everyone" },
    },
    // Show on field's Equipment icons switch (fork #1332), back to who it last showed. Unbound
    toggleEquipmentIcons: {
        labelKey: "actions.cues.toggleEquipmentIcons",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        toggleOnKey: "actions.cues.showEquipmentIcons",
        toggleOffKey: "actions.cues.hideEquipmentIcons",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
    },
    // Where those icons go: Settings › Field's Icon place. Unbound
    equipmentIconsBeside: {
        labelKey: "actions.cues.equipmentIconsBeside",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
        args: { place: "beside" },
    },
    equipmentIconsOnDot: {
        labelKey: "actions.cues.equipmentIconsOnDot",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
        args: { place: "dot" },
    },
    equipmentIconsOnNumber: {
        labelKey: "actions.cues.equipmentIconsOnNumber",
        keywordsKey: "actions.cues.equipmentIconsKeywords",
        category: "field",
        scope: "canvas",
        defaultBindings: [],
        args: { place: "label" },
    },
    // The keyboard and touch way to set where a cue ends (dragging its bar's end is the mouse's)
    cueEndAtPlayhead: {
        labelKey: "actions.cues.endAtPlayhead",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    toggleEquipmentLane: {
        labelKey: "actions.cues.toggleEquipmentLane",
        keywordsKey: "actions.cues.laneKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    toggleFacingLane: {
        labelKey: "actions.cues.toggleFacingLane",
        keywordsKey: "actions.cues.laneKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    toggleVisibleLane: {
        labelKey: "actions.cues.toggleVisibleLane",
        keywordsKey: "actions.cues.laneKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    togglePositionLane: {
        labelKey: "actions.cues.togglePositionLane",
        keywordsKey: "actions.cues.laneKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    toggleLowerBodyLane: {
        labelKey: "actions.cues.toggleLowerBodyLane",
        keywordsKey: "actions.cues.laneKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    // The picked Position cue (fork #1297). A toss's number: its whole turns in the air, which
    // sets how high it goes. The command bar asks it; the handler keeps it inside the toss's own
    // range. Unbound
    cueTossNumber: {
        labelKey: "actions.cues.tossNumber",
        keywordsKey: "actions.cues.positionCueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        params: [
            {
                key: "turns",
                labelKey: "actions.cues.params.turns",
                unit: "count",
                default: 1,
                range: { min: 1, max: 10 },
            },
        ],
    },
    // A toss back to the length its number takes at the tempo on its count. Unbound
    cueNaturalLength: {
        labelKey: "actions.cues.naturalLength",
        keywordsKey: "actions.cues.positionCueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // How many counts a position's change takes, leading into its cue's count (0 is at once).
    // Unbound
    cueChangeOver: {
        labelKey: "actions.cues.changeOver",
        keywordsKey: "actions.cues.positionCueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        params: [
            {
                key: "counts",
                labelKey: "actions.cues.params.length",
                unit: "count",
                default: 2,
                range: { min: 0 },
            },
        ],
    },
    // Facing cues (fork #993): where the selected performers face from the paused playhead, one
    // lasting cue that turns each from their own angle (`cues/facing.ts`). The field menu's Facing
    // submenu runs these; the sides' labels follow the field's side names (the handlers)
    facingFront: {
        labelKey: "actions.cues.setFacing",
        labelItemKey: "cues.facing.front",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Alt+0"],
    },
    facingBack: {
        labelKey: "actions.cues.setFacing",
        labelItemKey: "cues.facing.back",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Alt+B"],
    },
    facingSide1: {
        labelKey: "actions.cues.setFacing",
        labelItemKey: "cues.facing.side1",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Alt+1"],
    },
    facingSide2: {
        labelKey: "actions.cues.setFacing",
        labelItemKey: "cues.facing.side2",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Alt+2"],
    },
    facingTravel: {
        labelKey: "actions.cues.setFacing",
        labelItemKey: "cues.facing.travel",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    facingTurnLeft: {
        labelKey: "actions.cues.facingTurnLeft",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Alt+BracketLeft"],
    },
    facingTurnRight: {
        labelKey: "actions.cues.facingTurnRight",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Alt+BracketRight"],
    },
    // Angle…: asks the degrees (unwrapped: 360 is a spin, −270 turns the long way to side 2)
    facingAngle: {
        labelKey: "actions.cues.facingAngle",
        keywordsKey: "actions.cues.facingKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
        params: [
            {
                key: "degrees",
                labelKey: "actions.cues.params.degrees",
                unit: "degrees",
                default: 90,
            },
        ],
    },
    // The picked Facing cue's turn: its angle and counts, in the turn popover (the lane's
    // double-click)
    cueEditTurn: {
        labelKey: "actions.cues.editTurn",
        keywordsKey: "actions.cues.cueKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // A Facing keyframe (the diamond last focused, clicked or opened in the lane), else the picked
    // Facing cue, to another count without a drag (fork #1381). Move to count… asks the count in
    // the lane (Enter on a selected diamond, F2). Unbound
    cueMoveToCount: {
        labelKey: "actions.cues.moveToCount",
        keywordsKey: "actions.cues.moveKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // A count earlier or later: Alt+Left and Alt+Right on a focused diamond, as a DAW nudges a
    // clip and After Effects a keyframe. Only there (the `cueLane` scope, #1493): everywhere else
    // Alt+arrows nudge the selected marchers, and changing one doesn't change the other
    cueMoveEarlier: {
        labelKey: "actions.cues.moveEarlier",
        keywordsKey: "actions.cues.moveKeywords",
        category: "batchEdit",
        scope: "cueLane",
        defaultBindings: ["Alt+ArrowLeft"],
    },
    cueMoveLater: {
        labelKey: "actions.cues.moveLater",
        keywordsKey: "actions.cues.moveKeywords",
        category: "batchEdit",
        scope: "cueLane",
        defaultBindings: ["Alt+ArrowRight"],
    },
    setAllMarchersToNextPage: {
        labelKey: "actions.batchEdit.moveAllToNextSpots",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["$mod+Shift+N", "Control+Shift+N"],
    },
    setSelectedMarchersToNextPage: {
        labelKey: "actions.batchEdit.moveSelectedToNextSpots",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: ["Shift+N"],
    },

    // Alignment
    snapToNearestCustomFraction: {
        labelKey: "actions.alignment.snapToCustomFraction",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["1"],
    },
    lockX: {
        labelKey: "actions.alignment.lockX",
        toggleOnKey: "actions.alignment.lockXOn",
        toggleOffKey: "actions.alignment.lockXOff",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Y"],
    },
    lockY: {
        labelKey: "actions.alignment.lockY",
        toggleOnKey: "actions.alignment.lockYOn",
        toggleOffKey: "actions.alignment.lockYOff",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["X"],
    },
    // The Snap toggle (modifier roles, version A). Shift+S is the fine nudge down, so M, for the
    // magnet on its buttons
    toggleSnap: {
        labelKey: "actions.alignment.toggleSnap",
        toggleOnKey: "actions.alignment.snapOn",
        toggleOffKey: "actions.alignment.snapOff",
        keywordsKey: "actions.alignment.toggleSnapKeywords",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Shift+M"],
        ignoreRepeat: true,
    },
    alignVertically: {
        labelKey: "actions.alignment.alignVertically",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Alt+V"],
    },
    alignHorizontally: {
        labelKey: "actions.alignment.alignHorizontally",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Alt+H"],
    },
    evenlyDistributeVertically: {
        labelKey: "actions.alignment.distributeVertically",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Shift+V"],
    },
    evenlyDistributeHorizontally: {
        labelKey: "actions.alignment.distributeHorizontally",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Shift+H"],
    },
    flipHorizontal: {
        labelKey: "actions.alignment.flipHorizontal",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Alt+F"],
    },
    flipVertical: {
        labelKey: "actions.alignment.flipVertical",
        category: "alignment",
        scope: "canvas",
        defaultBindings: ["Alt+Shift+F"],
    },
    swapMarchers: {
        labelKey: "actions.swap.swap",
        category: "alignment",
        scope: "canvas",
        // Not Cmd/Ctrl+S: that saves, on desktop and on the web (fork #1491)
        defaultBindings: ["$mod+Shift+S"],
    },

    // UI
    // Start flag positions (#331): hold N to peek at the Hold N state, tap to latch it
    toggleStartFlagPositions: {
        labelKey: "actions.ui.toggleStartFlagPositions",
        keywordsKey: "actions.ui.toggleStartFlagPositionsKeywords",
        toggleOnKey: "actions.ui.showStartFlagPositions",
        toggleOffKey: "actions.ui.hideStartFlagPositions",
        category: "ui",
        scope: "canvas",
        defaultBindings: ["N"],
        ignoreRepeat: true,
    },
    toggleNextPagePaths: {
        labelKey: "actions.ui.toggleNextPaths",
        toggleOnKey: "actions.ui.showNextPaths",
        toggleOffKey: "actions.ui.hideNextPaths",
        category: "ui",
        scope: "canvas",
        defaultBindings: ["M"],
    },
    // Show on field's Drill numbers and Shape outlines switches (fork #1332), back to the
    // choice last shown. Unbound
    toggleMarcherLabels: {
        labelKey: "actions.ui.toggleMarcherLabels",
        keywordsKey: "actions.ui.toggleMarcherLabelsKeywords",
        toggleOnKey: "actions.ui.showMarcherLabels",
        toggleOffKey: "actions.ui.hideMarcherLabels",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    toggleShapeOutlines: {
        labelKey: "actions.ui.toggleShapeOutlines",
        keywordsKey: "actions.ui.toggleShapeOutlinesKeywords",
        toggleOnKey: "actions.ui.showShapeOutlines",
        toggleOffKey: "actions.ui.hideShapeOutlines",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // Performers drawn as figures seen from above (fork #1319): Show on field's Figures, back to
    // the choice last shown (with or without dots). Unbound
    togglePerformerFigures: {
        labelKey: "actions.ui.togglePerformerFigures",
        keywordsKey: "actions.ui.togglePerformerFiguresKeywords",
        toggleOnKey: "actions.ui.showPerformerFigures",
        toggleOffKey: "actions.ui.hidePerformerFigures",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // Facing carets on the field (fork #1316): Show on field's Facing. Unbound
    toggleFacingArrows: {
        labelKey: "actions.ui.toggleFacingArrows",
        keywordsKey: "actions.ui.toggleFacingArrowsKeywords",
        toggleOnKey: "actions.ui.showFacingArrows",
        toggleOffKey: "actions.ui.hideFacingArrows",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // Marchers and props off the field (Visible cues, fork #1245), drawn faint: Show on field's
    // Hidden. Unbound
    toggleHiddenOnField: {
        labelKey: "actions.ui.toggleHiddenOnField",
        keywordsKey: "actions.ui.toggleHiddenOnFieldKeywords",
        toggleOnKey: "actions.ui.showHiddenOnField",
        toggleOffKey: "actions.ui.hideHiddenOnField",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // The show's 3D venue under the 2D grid (#1207), back in the look last picked. Unbound: a
    // view picked now and then, from the display bar's Venue button or the palette
    toggleFieldVenue: {
        labelKey: "actions.ui.toggleFieldVenue",
        keywordsKey: "actions.ui.toggleFieldVenueKeywords",
        toggleOnKey: "actions.ui.showFieldVenue",
        toggleOffKey: "actions.ui.hideFieldVenue",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // The field seen from the performers' side, turned half a turn (`fieldViewTurns.ts`), or back
    // to the audience's. Unbound: from the View menu or the palette
    toggleFieldViewFrom: {
        labelKey: "actions.ui.toggleFieldViewFrom",
        keywordsKey: "actions.ui.toggleFieldViewFromKeywords",
        toggleOnKey: "actions.ui.viewFromPerformers",
        toggleOffKey: "actions.ui.viewFromAudience",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // The field turned a quarter turn on screen (`fieldViewTurns.ts`): the zoom box's rotate
    // button, the View menu and the palette. Unbound
    rotateFieldViewClockwise: {
        labelKey: "actions.ui.rotateFieldViewClockwise",
        keywordsKey: "actions.ui.toggleFieldViewFromKeywords",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    rotateFieldViewCounterclockwise: {
        labelKey: "actions.ui.rotateFieldViewCounterclockwise",
        keywordsKey: "actions.ui.toggleFieldViewFromKeywords",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // #1500: the zoom box's −, + and percentage buttons as commands. No default key (#1490 turned
    // field zoom keys down); Mod+scroll and a pinch zoom too
    fieldZoomIn: {
        labelKey: "actions.ui.fieldZoomIn",
        keywordsKey: "actions.ui.fieldZoomKeywords",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
        leavesPreviewFrame: true,
    },
    fieldZoomOut: {
        labelKey: "actions.ui.fieldZoomOut",
        keywordsKey: "actions.ui.fieldZoomKeywords",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
        leavesPreviewFrame: true,
    },
    fieldZoomReset: {
        labelKey: "actions.ui.fieldZoomReset",
        keywordsKey: "actions.ui.fieldZoomKeywords",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    toggleView3dCameraOnField: {
        labelKey: "actions.ui.toggleView3dCameraOnField",
        toggleOnKey: "actions.ui.showView3dCameraOnField",
        toggleOffKey: "actions.ui.hideView3dCameraOnField",
        category: "ui",
        scope: "canvas",
        defaultBindings: [],
    },
    // #315: the field's right-click menu, from the keyboard, at the selection. Enabled only with
    // a selection
    openFieldMenu: {
        labelKey: "actions.ui.openFieldMenu",
        category: "ui",
        scope: "canvas",
        defaultBindings: ["ContextMenu", "Shift+F10"],
        hiddenFromPalette: true,
    },
    openSettings: {
        labelKey: "actions.ui.openSettings",
        category: "ui",
        scope: "global",
        defaultBindings: ["$mod+Comma"],
    },
    // Opens Help: the user guide, or a prompt to copy for an AI assistant
    openHelp: {
        labelKey: "actions.ui.openHelp",
        keywordsKey: "actions.ui.openHelpKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: ["F1"],
    },
    // Opens the bug and feedback report window (fork #801). Desktop only for now.
    reportFeedback: {
        labelKey: "actions.ui.reportFeedback",
        keywordsKey: "actions.ui.reportFeedbackKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // Opens the reporter's "My reports" page on app.openmarch.com
    viewMyReports: {
        labelKey: "actions.ui.viewMyReports",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // Fork #404: looks for an update now and says what it found. Not in web builds without an
    // updater, which are the latest version on each load.
    checkForUpdates: {
        labelKey: "actions.ui.checkForUpdates",
        keywordsKey: "actions.ui.checkForUpdatesKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        hiddenFromPalette: !hasUpdater,
    },
    // Opens the 3D View window, or focuses it (3D View UI-1). Unbound by default.
    openView3d: {
        labelKey: "actions.ui.openView3d",
        keywordsKey: "actions.ui.openView3dKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // Opens the front ensemble and podiums view of the Marchers panel (instruments.md §6), as its
    // row at the top of the panel does. Unbound by default: a pit is set up about once per show
    openFrontEnsemble: {
        labelKey: "actions.ui.openFrontEnsemble",
        keywordsKey: "actions.ui.openFrontEnsembleKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // #1500: the sidebar's panel buttons as commands, each named for its button. As the button
    // does, it opens the panel, or closes it when it's the one open. Unbound. (Field is
    // `fieldEditMode`, Mobile app `exportToMobile`.)
    sidebarMarchers: {
        labelKey: "actions.ui.sidebarPanel",
        labelItemKey: "sidebar.marchers",
        keywordsKey: "actions.ui.sidebarPanelKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    sidebarMetronome: {
        labelKey: "actions.ui.sidebarPanel",
        labelItemKey: "sidebar.metronome",
        keywordsKey: "actions.ui.sidebarPanelKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    sidebarAppearance: {
        labelKey: "actions.ui.sidebarPanel",
        labelItemKey: "sidebar.appearance",
        keywordsKey: "actions.ui.sidebarPanelKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    sidebarProps: {
        labelKey: "actions.ui.sidebarPanel",
        labelItemKey: "sidebar.props",
        keywordsKey: "actions.ui.sidebarPanelKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    sidebarShowSettings: {
        labelKey: "actions.ui.sidebarPanel",
        labelItemKey: "sidebar.settings",
        keywordsKey: "actions.ui.sidebarPanelKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    // #1500: the tab on the field's right edge that shows and hides the Inspector (the tablet
    // layout; the desktop layout always shows it, so there it's off and says so). Unbound
    toggleInspector: {
        labelKey: "actions.ui.toggleInspector",
        keywordsKey: "actions.ui.toggleInspectorKeywords",
        toggleOnKey: "layout.showInspector",
        toggleOffKey: "layout.hideInspector",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
    },
    // #1500: the toolbar's tabs as commands, each named for its tab (`args.tab` is a
    // `ToolbarTab`). In the tablet layout it opens the tab's panel, or closes it when it's the
    // one open, as a tap on the tab does. Unbound
    toolbarTabFile: {
        labelKey: "actions.ui.toolbarTab",
        labelItemKey: "inspector.shape.fileTab",
        keywordsKey: "actions.ui.toolbarTabKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
        args: { tab: "file" },
    },
    toolbarTabAlignment: {
        labelKey: "actions.ui.toolbarTab",
        labelItemKey: "inspector.shape.alignmentTab",
        keywordsKey: "actions.ui.toolbarTabKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
        args: { tab: "alignment" },
    },
    toolbarTabShapes: {
        labelKey: "actions.ui.toolbarTab",
        labelItemKey: "inspector.shape.shapesTab",
        keywordsKey: "actions.ui.toolbarTabKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
        args: { tab: "shapes" },
    },
    toolbarTabPaths: {
        labelKey: "actions.ui.toolbarTab",
        labelItemKey: "toolbar.pathsTab",
        keywordsKey: "actions.ui.toolbarTabKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
        args: { tab: "paths" },
    },
    toolbarTabSelect: {
        labelKey: "actions.ui.toolbarTab",
        labelItemKey: "inspector.shape.selectTab",
        keywordsKey: "actions.ui.toolbarTabKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
        leavesPreviewFrame: true,
        ignoreRepeat: true,
        args: { tab: "select" },
    },
    // Opens the one selected item's edit view (a prop, front ensemble equipment, a podium), as its
    // row's edit button does; the field's right-click menu offers it on an item, and on a locked
    // marcher
    editSelectedItem: {
        labelKey: "actions.items.edit",
        keywordsKey: "actions.items.editKeywords",
        category: "edit",
        scope: "global",
        defaultBindings: [],
    },
    // The lock of the selected marchers, props and equipment (props epic step 2): a locked one
    // can't be clicked, boxed or moved on the field; a right-click on it offers Unlock, and one on
    // an unlocked selection offers Lock
    unlockSelectedItem: {
        labelKey: "actions.items.unlock",
        keywordsKey: "actions.items.lockKeywords",
        category: "edit",
        scope: "global",
        defaultBindings: [],
    },
    lockSelectedItem: {
        labelKey: "actions.items.lock",
        keywordsKey: "actions.items.lockKeywords",
        category: "edit",
        scope: "global",
        defaultBindings: [],
    },
    // Shows the one selected prop's resize and turn handles on the field (props epic step 2):
    // hidden otherwise, so a click on a prop moves it as it would a marcher
    resizeSelectedItem: {
        labelKey: "actions.items.resize",
        keywordsKey: "actions.items.resizeKeywords",
        category: "edit",
        scope: "global",
        defaultBindings: [],
    },
    // The Props panel's model import (fork #999): Import… asks for a model's files and shows its
    // review; an Imported tile places that model with a click on the field (args: the show
    // asset's `id` and `versionHash`). From the palette, with no model named, the Props panel
    // opens on its Imported group
    importModel: {
        labelKey: "actions.items.importModel",
        keywordsKey: "actions.items.importModelKeywords",
        category: "file",
        scope: "global",
        defaultBindings: [],
    },
    placeImportedModel: {
        labelKey: "actions.items.placeImportedModel",
        keywordsKey: "actions.items.placeImportedModelKeywords",
        category: "edit",
        scope: "global",
        defaultBindings: [],
    },
    // The Assets view (fork #1001): the show's imported assets, their credits and size
    openAssets: {
        labelKey: "actions.ui.openAssets",
        keywordsKey: "actions.ui.openAssetsKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // Opens the Props panel's Flags with Add flag open (fork #985): a flag's template and design
    addFlag: {
        labelKey: "actions.ui.addFlag",
        keywordsKey: "actions.ui.addFlagKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // Hands the show's flag `value` (args) to the selection from the paused playhead: an
    // Equipment cue, as the catalog's items are (fork #985). Without a flag, Props › Flags.
    equipmentShowFlag: {
        labelKey: "actions.cues.equipmentShowFlag",
        keywordsKey: "actions.cues.equipmentKeywords",
        category: "batchEdit",
        scope: "canvas",
        defaultBindings: [],
    },
    // Selects whoever holds the show's flag `value` (args) at the playhead
    selectHoldingShowFlag: {
        labelKey: "actions.cues.selectHoldingShowFlag",
        keywordsKey: "actions.cues.selectHoldingKeywords",
        category: "select",
        scope: "canvas",
        defaultBindings: [],
    },
    // Lists the assets nothing in the show uses and, once confirmed, removes them
    removeUnusedAssets: {
        labelKey: "actions.file.removeUnusedAssets",
        keywordsKey: "actions.file.removeUnusedAssetsKeywords",
        category: "file",
        scope: "global",
        defaultBindings: [],
    },
    // Opens the front ensemble's Add view (the pictures of every model), as its Add button does
    addFrontEnsembleEquipment: {
        labelKey: "actions.ui.addFrontEnsembleEquipment",
        keywordsKey: "actions.ui.addFrontEnsembleEquipmentKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: [],
    },
    // Preview: watch the show without editing it (the workspace switch's other mode)
    togglePreview: {
        labelKey: "actions.ui.togglePreview",
        keywordsKey: "actions.ui.togglePreviewKeywords",
        category: "ui",
        scope: "global",
        defaultBindings: ["Alt+P"],
        ignoreRepeat: true,
    },
    // UI-17 follow-up: ? lists every shortcut
    showShortcuts: {
        labelKey: "actions.ui.showShortcuts",
        category: "ui",
        scope: "global",
        defaultBindings: ["Shift+Slash"],
    },
    openCommandPalette: {
        labelKey: "actions.ui.openCommandPalette",
        category: "ui",
        scope: "global",
        defaultBindings: ["$mod+K"],
        allowInInputs: true,
        hiddenFromPalette: true,
    },
    // #354: `/` opens the same bar as ⌘K. Its own action so it isn't taken from inputs, where a
    // slash is typed
    openCommandBar: {
        labelKey: "actions.ui.openCommandBar",
        category: "ui",
        scope: "global",
        defaultBindings: ["Slash"],
        hiddenFromPalette: true,
    },

    // Shape tool (docs/timeline/research/shapes/06-box-v1.md): select marchers, open a shape, draw
    // it on the field, Enter places them. Escape is cancelAlignmentUpdates, which the open tool
    // takes over (shapes/tool/ShapeToolKeys).
    shapeBlock: {
        labelKey: "actions.shape.block",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["B"],
        args: { kind: "block" },
        // The command bar lists Shape › Box instead (#354), which asks the box's numbers
        hiddenFromPalette: true,
    },
    shapeCircle: {
        labelKey: "actions.shape.circle",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["O"],
        args: { kind: "circle" },
        // The command bar lists Shape › Circle instead, which asks the circle's numbers
        hiddenFromPalette: true,
    },
    shapeLine: {
        labelKey: "actions.shape.line",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["L"],
        args: { kind: "line" },
        // The command bar lists Shape › Line instead, which asks the line's numbers
        hiddenFromPalette: true,
    },
    // The Curve (#525): a Line whose points start smooth. No key of its own yet
    shapeCurve: {
        labelKey: "actions.shape.curveDraw",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        args: { kind: "curve" },
        hiddenFromPalette: true,
    },
    // The Arc (#634): a Line of two points bent as a circular arc. No key of its own yet
    shapeArc: {
        labelKey: "actions.shape.arc",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        args: { kind: "arc" },
        hiddenFromPalette: true,
    },
    // The favorites ring (#351): hold to aim and let go to pick a shape, tap to keep it open.
    // The ring takes the key's release, so a held key doesn't repeat it. From the palette it opens
    // latched, as a tap does (#411).
    openShapeRing: {
        labelKey: "actions.shape.ring",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["R"],
        ignoreRepeat: true,
        paletteArgs: { latched: true },
    },
    applyShape: {
        labelKey: "actions.shape.apply",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["Enter"],
    },
    // Place without keeping the shape: the marchers go to their spots as a plain move does, and
    // no shape is saved, as Place then Ungroup would leave them. Shift-click on Place does the same
    applyShapeLoose: {
        labelKey: "actions.shape.applyLoose",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["Shift+Enter"],
    },
    // While drawing a line point by point, the last point taken back (owner, option A on #522).
    // Handled only then (shapes/tool/ShapeToolKeys), so the keys do nothing else meanwhile
    shapeRemoveLastPoint: {
        labelKey: "actions.shape.removeLastPoint",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["Backspace", "Delete"],
        // One point a press: a held key doesn't run the line back to its start
        ignoreRepeat: true,
        hiddenFromPalette: true,
    },
    // The open shape thrown away, placing nothing (tablet 1.4): the touch layout's Discard, as
    // Escape is with a keyboard. While clicking a line's points, those points; mid-drag, the drag.
    // No key of its own: Escape already does it (shapes/tool/ShapeToolKeys)
    shapeDiscard: {
        labelKey: "actions.shape.discard",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Drawing a polygon prop (C2.1): finished now, as its double-click does, and its last corner
    // taken back (tablet 1.4, the drawing card's Finish and Undo point). No keys: the mouse
    // double-clicks (field/fieldPropTool)
    propFinishDrawing: {
        labelKey: "actions.prop.finishDrawing",
        category: "edit",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    propRemoveLastPoint: {
        labelKey: "actions.prop.removeLastPoint",
        category: "edit",
        scope: "canvas",
        defaultBindings: [],
    },
    // The prop tool turned off, drawing or placing nothing (#873): the drawing card's Cancel. No
    // key of its own: Escape already does it (cancelAlignmentUpdates)
    propCancelDrawing: {
        labelKey: "actions.prop.cancelDrawing",
        category: "edit",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // A mirrored paste's Mirror choice (Paste mirrored): which ways it mirrors through its point.
    // No keys: the flip keys switch each way
    mirrorSideToSide: {
        labelKey: "actions.shape.mirrorSideToSide",
        keywordsKey: "actions.shape.mirrorKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    mirrorFrontToBack: {
        labelKey: "actions.shape.mirrorFrontToBack",
        keywordsKey: "actions.shape.mirrorKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    mirrorBoth: {
        labelKey: "actions.shape.mirrorBoth",
        keywordsKey: "actions.shape.mirrorKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // The floating editor's turn and Recalculate (#429), for the open or selected shape only. While
    // one is shown, Alt+F and Alt+Shift+F (flipHorizontal/flipVertical) flip the shape instead of
    // the marchers, or switch a mirrored paste's Mirror ways (shapes/editor/ShapeEditorBar)
    shapeQuarterTurn: {
        labelKey: "actions.shape.quarterTurn",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["Alt+R"],
        // One press, one turn or recalculation: a held key doesn't repeat it (review)
        ignoreRepeat: true,
    },
    shapeEvenOut: {
        labelKey: "actions.shape.evenOut",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        // No key: every letter a designer would reach for is taken (Shift+E steps a beat)
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Expand and Shrink keeping the proportions (#489): from the palette and the editor's buttons,
    // no key until one is asked for
    shapeExpand: {
        labelKey: "actions.shape.expand",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
    },
    shapeShrink: {
        labelKey: "actions.shape.shrink",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
    },
    shapeRecalculate: {
        labelKey: "actions.shape.recalculate",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["Shift+R"],
        // One press, one turn or recalculation: a held key doesn't repeat it (review)
        ignoreRepeat: true,
    },
    // Who goes where picked by hand on the open or selected placed shape (09-who-goes-where.md):
    // click or drag through marchers and spots; W as in "who". Again, Enter or Escape is Done
    shapePickByHand: {
        labelKey: "actions.shape.pickByHand",
        keywordsKey: "actions.shape.keywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["W"],
        ignoreRepeat: true,
    },
    // Preview the move into the open or selected placed shape (09-who-goes-where.md): the
    // marchers walk from where they start to their spots, again to stop. The editor's Preview
    // button runs it; Space does while picking by hand (playPause), no key of its own
    shapePreviewMove: {
        labelKey: "actions.shape.previewMove",
        keywordsKey: "actions.shape.previewMoveKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // The shape on its own (#558): hold H to hide the marchers, its spots and walks, tap to keep
    // them hidden; the editor's eye button and the palette turn the latch over. Drawing only, but
    // filed with the shape's keys, which Preview turns off: no shape is edited there
    shapeHideMarchers: {
        labelKey: "actions.shape.hideMarchers",
        keywordsKey: "actions.shape.hideMarchersKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["H"],
        ignoreRepeat: true,
    },

    // Group the selected marchers into a shape as they stand (#603): nobody moves. ⌘G / Ctrl+G, as
    // in design tools, paired with Ungroup; Go to keeps plain G (owner, 2026-11-02)
    // (shapes/placed/groupMarchers)
    shapeGroup: {
        labelKey: "actions.shape.group",
        keywordsKey: "actions.shape.groupKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["$mod+G", "Control+G"],
        ignoreRepeat: true,
    },

    // Ungroup the selected placed shape: its marchers stay put and stop being a shape. On a later
    // page it's that page's change, as an edit there is (shapes/placed/ungroupShape)
    shapeUngroup: {
        labelKey: "actions.shape.ungroup",
        keywordsKey: "actions.shape.ungroupKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: ["$mod+Shift+G", "Control+Shift+G"],
        ignoreRepeat: true,
    },

    // Split here (#1336): the placed Line, Curve or Arc selected whole cut in two where the field's
    // menu was opened on it, between two marchers. It needs that point, so it isn't in the palette
    shapeSplitHere: {
        labelKey: "actions.shape.splitHere",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        hiddenFromPalette: true,
    },

    // Split… (#1358): the selected shape's split marks from the keyboard, the scissors on the
    // middle one; the arrows step through them (Shift and the arrows move a circle's far end),
    // Enter cuts and Escape cancels (PlacedBoxKeys). In the palette and the keyboard's field menu
    shapeSplit: {
        labelKey: "actions.shape.split",
        keywordsKey: "actions.shape.splitKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
    },

    // Split from here… (#1337): on a placed circle, the scissors at the gap where the field's menu
    // was opened armed, the next click choosing where the cut ends: an uneven cut without a drag
    shapeSplitFromHere: {
        labelKey: "actions.shape.splitFromHere",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        hiddenFromPalette: true,
    },

    // Pathways step 1 (ADR 0016): the Path pen draws a cornered path for one selected marcher's
    // move at the playhead. P as in design tools' pen. While it draws, Enter (applyShape) finishes,
    // Backspace (shapeRemoveLastPoint) takes the last corner back and Escape
    // (cancelAlignmentUpdates) cancels, handled only then (pathways/PathPenKeys)
    pathPen: {
        labelKey: "actions.path.pen",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: ["P"],
        ignoreRepeat: true,
    },
    // Opens the selected marcher's path at the playhead for editing, as a double-click on it does
    // (owner, 2026-11-04). No key: shapes have none for editing points (Enter places a shape)
    editPath: {
        labelKey: "actions.path.edit",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Record path: arms Record mode on the edit window (start flag to playhead) for the selected
    // marchers; pressed again it records a take (a count-in, then the window plays while you drag
    // them; what you drag becomes their exact paths), and pressed while recording it stops and
    // keeps the take. Alt+Shift+R: R and Shift+R are the shape ring's
    recordPath: {
        labelKey: "actions.path.record",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: ["Alt+Shift+R"],
        ignoreRepeat: true,
    },
    // Remove path (AP-R2), the path open or not: the move goes straight again. No key, so it
    // can't happen by accident (owner, 2026-11-04): the path's menu, its bar and the palette
    removePath: {
        labelKey: "actions.path.remove",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },

    // Pathways step 3b: Re-fit stretches the path onto where its marchers stand now; the rest act on
    // the lane or key picked on the open group path. No keys of their own: the path's bar, its
    // menus and the palette
    refitPath: {
        labelKey: "actions.path.refit",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    adjustRemoveKey: {
        labelKey: "actions.path.adjustRemoveKey",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Edit <name>'s line (pathways interaction round 3, was Adjust): the selected member's line
    // alone, editable, its handles shown at once. On the floating path bar, the Path menus and in
    // the palette; no keys
    editLine: {
        labelKey: "actions.path.editLine",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    adjustResetSpot: {
        labelKey: "actions.path.adjustResetSpot",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    adjustAcknowledge: {
        labelKey: "actions.path.adjustAcknowledge",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },

    // Pathways step 3c: a group path's members break off with a copy of it that keeps the group's
    // counts (Detach, AP-R9) or follow it again (Rejoin, AP-R10). On the floating path bar and in
    // the palette; no keys
    detachPath: {
        labelKey: "actions.path.detachFromGroup",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Detach all (round 5): with every member of a group path selected, each gets its own copy and
    // the group path ends. Under the bar's ···, beside Remove path, and in the Path menus and palette
    detachAllPath: {
        labelKey: "actions.path.detachAll",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    rejoinPath: {
        labelKey: "actions.path.rejoinGroup",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },

    // Pathways step 4 (spec Appendix K): Follow draws a trail for the selected line with the Path
    // pen, and the line follows it, leader first, into its end spots (AP-T1). Shift+L as in
    // "leader", beside the Line's L. Reverse makes the other end lead (AP-T3), on the leader's
    // mark, the path bar, the trail's menu and Alt+L
    followTrail: {
        labelKey: "actions.path.follow",
        keywordsKey: "actions.path.followKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: ["Shift+L"],
        ignoreRepeat: true,
    },
    // Pathways step 4c (DL-17): ▶ Preview on the Follow tool's bar loops the line's walk. No key:
    // the bar's button and the palette
    followPreview: {
        labelKey: "actions.path.followPreview",
        keywordsKey: "actions.path.followKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Pathways step 9 (spec L.10, RP-1): the Follow tool's Ends, as commands so the bar, the
    // palette and a custom key reach the same choice. No keys by default
    followEndsTrail: {
        labelKey: "actions.path.followEndsTrail",
        keywordsKey: "actions.path.followKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    followEndsKeep: {
        labelKey: "actions.path.followEndsKeep",
        keywordsKey: "actions.path.followKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    followEndsRipple: {
        labelKey: "actions.path.followEndsRipple",
        keywordsKey: "actions.path.followKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    reverseTrail: {
        labelKey: "actions.path.reverse",
        keywordsKey: "actions.path.followKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: ["Alt+L"],
        ignoreRepeat: true,
    },

    // Pathways step 4g: a line's order on the field. Show order cycles the field display bar's
    // setting (off and while selected; Always is picked on the bar). Set order sweeps the
    // selected marchers in order. O is the Circle's, so Alt+O shows and Shift+O sets. Reverse and
    // Clear have no key: the toolbar, the field's menu and the palette
    toggleMarcherOrder: {
        labelKey: "actions.path.showOrder",
        keywordsKey: "actions.path.orderKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: ["Alt+O"],
        ignoreRepeat: true,
    },
    setMarcherOrder: {
        labelKey: "actions.path.setOrder",
        keywordsKey: "actions.path.orderKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: ["Shift+O"],
        ignoreRepeat: true,
    },
    reverseMarcherOrder: {
        labelKey: "actions.path.reverseOrder",
        keywordsKey: "actions.path.orderKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    clearMarcherOrder: {
        labelKey: "actions.path.clearOrder",
        keywordsKey: "actions.path.orderKeywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },

    // Pathways step 2: the selected point of an open path made a corner, or smooth, as a Line's
    // Corner | Smooth (the point's menu, a double-click, the path's floating editor). No keys,
    // as a Line's corner type has none
    pathPointCorner: {
        labelKey: "actions.path.pointCorner",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    pathPointSmooth: {
        labelKey: "actions.path.pointSmooth",
        keywordsKey: "actions.path.keywords",
        category: "path",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },

    // Select one marcher of the placed box selected whole, going inside the box: what a
    // double-click on a member does, as a field menu entry for a tablet (tablet 1.5). The field's
    // menu passes the marcher pressed (`args.marcherId`); it needs one, so it isn't in the palette
    shapeEnterBox: {
        labelKey: "actions.shape.enterBox",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        hiddenFromPalette: true,
    },

    // The open shape's pivot back to the center: what a double-click on the pivot does, as an
    // entry in the floating editor's pivot menu for a tablet (tablet 1.5)
    shapeCenterPivot: {
        labelKey: "actions.shape.centerPivot",
        keywordsKey: "actions.shape.centerPivotKeywords",
        category: "shape",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },

    // Copy and paste a formation (#961, owner 2026-11-15): Copy keeps where the selected marchers
    // stand (one whole placed shape as a shape); Paste shows it on the marchers selected then, as
    // an open shape centered on them that Enter places, and Paste exactly starts it where it was
    // copied. Nothing is created, so there's no Cut or Duplicate. The app's own clipboard, not the
    // system's; in a text field these keys stay the text's (shapes/clipboard)
    copyFormation: {
        labelKey: "actions.edit.copy",
        keywordsKey: "actions.edit.copyKeywords",
        category: "edit",
        scope: "canvas",
        defaultBindings: ["$mod+C", "Control+C"],
        ignoreRepeat: true,
    },
    pasteFormation: {
        labelKey: "actions.edit.paste",
        keywordsKey: "actions.edit.pasteKeywords",
        category: "edit",
        scope: "canvas",
        defaultBindings: ["$mod+V", "Control+V"],
        ignoreRepeat: true,
    },
    // A copied shape pasted as its exact positions rather than rebuilt for any count: the
    // Clipboard card's Shape | Positions switch (owner 2026-11-15). No key
    pasteAsPositions: {
        labelKey: "actions.edit.pasteAsPositions",
        keywordsKey: "actions.edit.pasteAsPositionsKeywords",
        category: "edit",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    // Empty the formation clipboard: the Clipboard card's Clear. No key
    clearClipboard: {
        labelKey: "actions.edit.clearClipboard",
        keywordsKey: "actions.edit.clearClipboardKeywords",
        category: "edit",
        scope: "canvas",
        defaultBindings: [],
        ignoreRepeat: true,
    },
    pasteFormationInPlace: {
        labelKey: "actions.edit.pasteInPlace",
        keywordsKey: "actions.edit.pasteInPlaceKeywords",
        category: "edit",
        scope: "canvas",
        defaultBindings: ["$mod+Shift+V", "Control+Shift+V"],
        ignoreRepeat: true,
    },
    // Paste mirrored: the copy where it was copied, mirrored side to side through a point the
    // user places (the last one used, the 50 the first time). While it's open, its editor's Mirror
    // choice (the mirror* actions below) and the flip keys pick which ways it mirrors, and the
    // arrow keys move the point (shapes/tool/mirror.ts)
    pasteMirrored: {
        labelKey: "actions.edit.pasteMirrored",
        keywordsKey: "actions.edit.pasteMirroredKeywords",
        category: "edit",
        scope: "canvas",
        defaultBindings: ["$mod+Alt+V", "Control+Alt+V"],
        ignoreRepeat: true,
    },

    // Cursor mode
    cancelAlignmentUpdates: {
        labelKey: "actions.alignment.cancelUpdates",
        category: "cursor",
        scope: "canvas",
        defaultBindings: ["Escape"],
    },

    // Select
    // Global so it works right after clicking a set on the timeline (shape sims)
    selectAllMarchers: {
        labelKey: "actions.select.selectAll",
        category: "select",
        scope: "global",
        defaultBindings: ["$mod+A", "Control+A"],
    },
    // Everyone in the selected performers' sections, from one of them (the field menu's Select
    // submenu). Unbound
    selectSameSection: {
        labelKey: "actions.select.sameSection",
        keywordsKey: "actions.select.sameSectionKeywords",
        category: "select",
        scope: "global",
        defaultBindings: [],
    },
    // Everyone holding what the selected performers hold at the playhead (the field menu's Select
    // submenu, timeline mode; #1382), as Select same section does for sections. Unbound
    selectSameEquipment: {
        labelKey: "actions.select.sameEquipment",
        keywordsKey: "actions.select.sameEquipmentKeywords",
        category: "select",
        scope: "global",
        defaultBindings: [],
    },
    // A whole group at once, the one named in `args` (`section`: a section's name, `family`: a
    // family's name, `tag`: a tag's id); `add` adds it to the selection. The Select tab's lists and
    // the field menu's Select › Section, Family and Tag run these. Each needs its group, so the
    // palette lists them as branches with one entry per group (`useSelectByPaletteSource`). Unbound
    selectSection: {
        labelKey: "actions.select.section",
        keywordsKey: "actions.select.sectionKeywords",
        category: "select",
        scope: "global",
        defaultBindings: [],
        hiddenFromPalette: true,
    },
    selectFamily: {
        labelKey: "actions.select.family",
        keywordsKey: "actions.select.familyKeywords",
        category: "select",
        scope: "global",
        defaultBindings: [],
        hiddenFromPalette: true,
    },
    selectTag: {
        labelKey: "actions.select.tag",
        keywordsKey: "actions.select.tagKeywords",
        category: "select",
        scope: "global",
        defaultBindings: [],
        hiddenFromPalette: true,
    },
    // The field's Select tool (`fieldSelectTool.ts`): a mouse drag from empty field draws a box or
    // a lasso. V, the selection tool's key in Figma and Illustrator (L is Shape › Line)
    toggleLassoSelect: {
        labelKey: "actions.select.toggleLasso",
        keywordsKey: "actions.select.toggleLassoKeywords",
        category: "select",
        scope: "canvas",
        defaultBindings: ["V"],
        ignoreRepeat: true,
    },

    // keyframes (#304): the selected marchers Defined on the count shown lose that
    // coordinate and follow from earlier; later pages keep their spots. Unbound
    timelineUnsetHere: {
        labelKey: "actions.timeline.unsetHere",
        labelHoldTerms: true,
        keywordsKey: "actions.timeline.unsetHereKeywords",
        category: "timeline",
        scope: "canvas",
        defaultBindings: [],
    },

    // keyframes (#305): as Unset here, but the later pages that followed the spot follow
    // back to the earlier one. Its handler names the pages ("Unset here and on Pages 3–5"). Unbound
    timelineUnsetHereAndFollowing: {
        labelKey: "actions.timeline.unsetHereAndFollowing",
        labelHoldTerms: true,
        keywordsKey: "actions.timeline.unsetHereKeywords",
        category: "timeline",
        scope: "canvas",
        defaultBindings: [],
    },

    // Tablet 0.6 (#846): Basic or Expert from the palette, as Settings › Timeline switches it. No
    // key: none is free that reads as this, and switching is rare
    toggleEditorMode: {
        labelKey: "actions.timeline.toggleEditorMode",
        keywordsKey: "actions.timeline.toggleEditorModeKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },

    // Opens the transport's go-to box: type a page, a measure ("m23") or a rehearsal mark
    timelineGoTo: {
        labelKey: "actions.timeline.goTo",
        category: "timeline",
        scope: "global",
        defaultBindings: ["G"],
        ignoreRepeat: true,
    },

    // UI-9: a page flag at the paused playhead, as its right-click menu does. F for flag; Shift
    // for the smaller step (as Shift+Q/E steps a beat), a subset page keeping later pages' numbers
    timelineCreatePageAtPlayhead: {
        labelKey: "actions.timeline.createPageAtPlayhead",
        category: "timeline",
        scope: "global",
        defaultBindings: ["F"],
        ignoreRepeat: true,
    },
    timelineCreateSubsetAtPlayhead: {
        labelKey: "actions.timeline.createSubsetAtPlayhead",
        category: "timeline",
        scope: "global",
        defaultBindings: ["Shift+F"],
        ignoreRepeat: true,
    },

    // UI-27: the move the playhead is inside becomes two that meet there (Expert); unbound
    timelineSplitMoveAtPlayhead: {
        labelKey: "actions.timeline.splitMoveAtPlayhead",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    // UI-25: split the selected marchers off the window's move, or merge a split move back into
    // its page (Expert timeline mode; not registered in Basic, so hidden there)
    splitSelectedIntoNewMove: {
        labelKey: "actions.timeline.splitSelectedIntoNewMove",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    mergeMoveIntoPage: {
        labelKey: "actions.timeline.mergeMoveIntoPage",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },

    // Tablet 3.2 (#885): one step of the timeline's zoom, about the playhead when it's in view.
    // The touch layout's ± buttons and tempo mode's transport buttons; no key (Mod+scroll zooms)
    timelineZoomIn: {
        labelKey: "actions.timeline.zoomIn",
        keywordsKey: "actions.timeline.zoomKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    timelineZoomOut: {
        labelKey: "actions.timeline.zoomOut",
        keywordsKey: "actions.timeline.zoomKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: [],
    },
    // Tablet 3.5 (#888): Fit the show in view, or back to the zoom from before, for the touch
    // transport's "…", the palette and Shift+Z (#1493). The timeline that owns its zoom runs it
    // (`useTimelineZoom`); its key does nothing while a popover, menu or dialog is open
    timelineFit: {
        labelKey: "actions.timeline.fit",
        keywordsKey: "actions.timeline.zoomKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: ["Shift+Z"],
        ignoreRepeat: true,
    },
    // #443: frame the selected marchers on the field, or fit the field with nothing selected.
    // Shift+2 as in Figma; also the zoom box's button and the palette. Never automatic
    fieldZoomToSelection: {
        labelKey: "actions.navigation.zoomToSelection",
        keywordsKey: "actions.navigation.zoomToSelectionKeywords",
        category: "navigation",
        scope: "global",
        defaultBindings: ["Shift+2"],
    },
    // Tablet 3.5 (#888): tempo mode ("Edit music") on or off, for the touch transport's "…", the
    // palette and Shift+T (#1493). Its key does nothing while a dialog or menu has the keys
    toggleTempoMode: {
        labelKey: "actions.timeline.toggleTempoMode",
        keywordsKey: "actions.timeline.toggleTempoModeKeywords",
        category: "timeline",
        scope: "global",
        defaultBindings: ["Shift+T"],
        ignoreRepeat: true,
    },
    // Tap tempo while editing music (#1061, #1493): each press is a tap, timed from when the key
    // went down. The tempo band runs it, so it works only in tempo mode
    tapTempo: {
        labelKey: "actions.timeline.tapTempo",
        keywordsKey: "actions.timeline.tapTempoKeywords",
        category: "timeline",
        scope: "tempo",
        defaultBindings: ["T"],
        ignoreRepeat: true,
    },
    // Field edits (#823, src/field/edits): the field's checkpoints, each one undo step. The ones
    // that need no checkpoint picked are here; remove, move, update, settings and templates are
    // called by name (runFieldEdit / applyFieldEdits) until the Edit field mode (#824) has a
    // checkpoint selection to give them. Unbound
    fieldAddXCheckpoint: {
        labelKey: "actions.field.addXCheckpoint",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "global",
        defaultBindings: [],
    },
    fieldAddYCheckpoint: {
        labelKey: "actions.field.addYCheckpoint",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "global",
        defaultBindings: [],
    },
    fieldAddXCheckpointSeries: {
        labelKey: "actions.field.addXCheckpointSeries",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "global",
        defaultBindings: [],
        params: [
            {
                key: "every",
                labelKey: "actions.field.params.every",
                unit: "steps",
                default: 4,
                range: { min: 0.5 },
            },
            {
                key: "to",
                labelKey: "actions.field.params.toSide",
                unit: "steps",
                default: 80,
                range: { min: 0 },
            },
        ],
    },
    fieldAddYCheckpointSeries: {
        labelKey: "actions.field.addYCheckpointSeries",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "global",
        defaultBindings: [],
        params: [
            {
                key: "every",
                labelKey: "actions.field.params.every",
                unit: "steps",
                default: 4,
                range: { min: 0.5 },
            },
            {
                key: "to",
                labelKey: "actions.field.params.toBack",
                unit: "steps",
                default: 84,
                range: { min: 0 },
            },
        ],
    },
    // The Field panel (#824). Opening it is global; the rest are the panel's keys, handled only
    // while it's open, and the line keys only while Edit lines is on (useFieldEditModeActions)
    fieldEditMode: {
        labelKey: "actions.field.editField",
        keywordsKey: "actions.field.editFieldKeywords",
        category: "field",
        scope: "global",
        defaultBindings: ["$mod+Shift+E", "Control+Shift+E"],
    },
    // Opens the Field panel on its Lines tab (#824). No key: E is the next page everywhere
    fieldEditLines: {
        labelKey: "actions.field.editLines",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "global",
        defaultBindings: [],
    },
    fieldEditDone: {
        labelKey: "actions.field.done",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Escape"],
    },
    // The Field panel's X (#824): puts the field back as it was when the panel opened, one undo step
    fieldEditDiscard: {
        labelKey: "actions.field.discard",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
    fieldEditMirror: {
        labelKey: "actions.field.mirror",
        toggleOnKey: "actions.field.mirrorOn",
        toggleOffKey: "actions.field.mirrorOff",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["M"],
        ignoreRepeat: true,
    },
    fieldEditAddXLine: {
        labelKey: "actions.field.addXLine",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["X"],
    },
    fieldEditAddYLine: {
        labelKey: "actions.field.addYLine",
        keywordsKey: "actions.field.checkpointKeywords",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Y"],
    },
    fieldEditEditLine: {
        labelKey: "actions.field.editLine",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Enter", "F2"],
    },
    fieldEditDeleteLines: {
        labelKey: "actions.field.deleteLines",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Delete", "Backspace"],
    },
    fieldEditToggleVisible: {
        labelKey: "actions.field.toggleVisible",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["H"],
    },
    fieldEditToggleReference: {
        labelKey: "actions.field.toggleReference",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["R"],
    },
    fieldEditNextLine: {
        labelKey: "actions.field.nextLine",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Tab"],
    },
    fieldEditPreviousLine: {
        labelKey: "actions.field.previousLine",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Shift+Tab"],
    },
    // The keyboard's way out of the field (where Tab walks lines) to the bar and the inspector
    fieldEditNextPane: {
        labelKey: "actions.field.nextPane",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["F6"],
        allowInInputs: true,
    },
    fieldEditPreviousPane: {
        labelKey: "actions.field.previousPane",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: ["Shift+F6"],
        allowInInputs: true,
    },
    fieldEditImportImage: {
        labelKey: "actions.field.importImage",
        keywordsKey: "actions.field.imageKeywords",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
    fieldEditRemoveImage: {
        labelKey: "actions.field.removeImage",
        keywordsKey: "actions.field.imageKeywords",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
    fieldEditSelectAllLines: {
        labelKey: "actions.field.selectAllLines",
        category: "field",
        scope: "fieldEdit",
        // ⌘A / Ctrl+A is Select all marchers' (global); the mode takes it over while it's on
        defaultBindings: [],
    },
    fieldEditSelectAllXLines: {
        labelKey: "actions.field.selectAllXLines",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
    fieldEditSelectAllYLines: {
        labelKey: "actions.field.selectAllYLines",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
    fieldEditEveryOther: {
        labelKey: "actions.field.everyOther",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
    fieldEditResetNames: {
        labelKey: "actions.field.resetNames",
        category: "field",
        scope: "fieldEdit",
        defaultBindings: [],
    },
} satisfies Record<string, ActionDefinition>;

export const ACTIONS = {
    ...STATIC_ACTIONS,
    ...buildNudgeActions(),
    ...buildFieldLineNudgeActions(),
    ...buildEquipmentActions(),
    ...buildPositionActions(),
    ...buildLowerBodyActions(),
} as const satisfies Record<string, ActionDefinition>;

export type ActionId = keyof typeof ACTIONS;

export const ACTION_IDS = Object.keys(ACTIONS) as ActionId[];

/** Whether a string from outside the code (storage, a link) names an action */
export function isActionId(id: string): id is ActionId {
    return Object.hasOwn(ACTIONS, id);
}

export const NUDGE_ACTION_IDS = ACTION_IDS.filter((id) =>
    id.startsWith("moveSelectedMarchers"),
);

/** The keys of a focused cue in a cue lane (#1493) */
export const CUE_LANE_ACTION_IDS = ACTION_IDS.filter(
    (id) => ACTIONS[id].scope === "cueLane",
);

/** The Edit field mode's arrows (#824) */
export const FIELD_LINE_NUDGE_ACTION_IDS = ACTION_IDS.filter((id) =>
    id.startsWith("fieldEditNudge"),
);

export const EXPORT_ACTION_IDS = [
    "openExportDialog",
    "exportCoordinateSheets",
    "exportDrillCharts",
    "exportVideo",
    "exportToMobile",
] as const satisfies readonly ActionId[];

export function getActionDefinition(id: ActionId): ActionDefinition {
    return ACTIONS[id];
}

/** Categories of actions that don't change the show (for usage analytics: what an undo right after can blame). */
const NON_EDIT_CATEGORIES: ReadonlySet<ActionCategory> = new Set([
    "file",
    "navigation",
    "playback",
    "ui",
    "cursor",
    "select",
]);

/** Actions in edit categories that still don't change the show: views, modes and copying. */
const NON_EDIT_ACTIONS: ReadonlySet<string> = new Set([
    "timelineZoomIn",
    "timelineZoomOut",
    "timelineFit",
    "toggleSnap",
    "toggleEditorMode",
    "toggleTempoMode",
    "tapTempo",
    "copyFormation",
    "followPreview",
    "toggleMarcherOrder",
]);

/**
 * Whether the action changes the show, judged by its category, less views, modes, copying and
 * selecting. Unknown ids are not edits.
 */
export function isEditAction(id: string): boolean {
    const action = (
        ACTIONS as Partial<Record<string, { category: ActionCategory }>>
    )[id];
    return (
        action !== undefined &&
        !NON_EDIT_CATEGORIES.has(action.category) &&
        !NON_EDIT_ACTIONS.has(id) &&
        !id.startsWith("fieldEditSelectAll")
    );
}
