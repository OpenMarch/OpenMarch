import {
    FieldProperties,
    Checkpoint,
    YardNumberCoordinates,
} from "@openmarch/core";

/** Six-man (UIL) field: 80 yards between the goal lines, 40 yards wide, 10-yard end zones */
const SIX_MAN_FIELD_LENGTH_YARDS = 80;
const SIX_MAN_FIELD_WIDTH_STEPS = 64; // 40 yards at 22.5-inch (8 to 5) steps
/** Six-man hashes (inbound lines) are 40 feet from each sideline: 21.33 steps */
const SIX_MAN_HASH_STEPS_FROM_SIDELINE = 21;

const FootballTemplates = {
    HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES: new FieldProperties({
        name: "High school football field (no end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithoutEndZones(),
        yCheckpoints: createHighSchoolFootballYCheckpoints(),
        yardNumberCoordinates: getFootballYardNumberCoordinates("non-pro"),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    COLLEGE_FOOTBALL_FIELD_NO_END_ZONES: new FieldProperties({
        name: "College football field (no end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithoutEndZones(),
        yCheckpoints: createCollegeFootballYCheckpoints(),
        yardNumberCoordinates: getFootballYardNumberCoordinates("non-pro"),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    PRO_FOOTBALL_FIELD_NO_END_ZONES: new FieldProperties({
        name: "Pro football field (no end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithoutEndZones(),
        yCheckpoints: createProFootballYCheckpoints(),
        yardNumberCoordinates: getFootballYardNumberCoordinates("pro"),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    HIGH_SCHOOL_FOOTBALL_FIELD_WITH_END_ZONES: new FieldProperties({
        name: "High school football field (with end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithEndZones(),
        yCheckpoints: createHighSchoolFootballYCheckpoints(),
        yardNumberCoordinates: getFootballYardNumberCoordinates("non-pro"),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    COLLEGE_FOOTBALL_FIELD_WITH_END_ZONES: new FieldProperties({
        name: "College football field (with end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithEndZones(),
        yCheckpoints: createCollegeFootballYCheckpoints(),
        yardNumberCoordinates: getFootballYardNumberCoordinates("non-pro"),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    PRO_FOOTBALL_FIELD_WITH_END_ZONES: new FieldProperties({
        name: "Pro football field (with end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithEndZones(),
        yCheckpoints: createProFootballYCheckpoints(),
        yardNumberCoordinates: getFootballYardNumberCoordinates("pro"),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    SIX_MAN_FOOTBALL_FIELD_NO_END_ZONES: new FieldProperties({
        name: "Six-man football field (no end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithoutEndZones(
            SIX_MAN_FIELD_LENGTH_YARDS,
        ),
        yCheckpoints: createSixManFootballYCheckpoints(),
        yardNumberCoordinates: getSixManYardNumberCoordinates(),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
    SIX_MAN_FOOTBALL_FIELD_WITH_END_ZONES: new FieldProperties({
        name: "Six-man football field (with end zones)",
        xCheckpoints: createFootballFieldXCheckpointsWithEndZones(
            SIX_MAN_FIELD_LENGTH_YARDS,
        ),
        yCheckpoints: createSixManFootballYCheckpoints(),
        yardNumberCoordinates: getSixManYardNumberCoordinates(),
        stepSizeInches: 22.5,
        halfLineXInterval: 4,
        halfLineYInterval: 4,
        useHashes: true,
        isCustom: false,
    }),
} as const;

export default FootballTemplates;

/******************* Football Fields  *******************/
// General
/**
 * @param lengthYards Yards between the goal lines (100 for 11-man, 80 for six-man). The
 *                    midfield line is half of this.
 * @returns The x checkpoints for a football field (the yard lines).
 * 0 is the center of the field. To negative is side 1, to positive is side 2.
 */
function createFootballFieldXCheckpointsWithoutEndZones(
    lengthYards = 100,
): Checkpoint[] {
    const xCheckpoints: Checkpoint[] = [];
    const midfield = lengthYards / 2;

    let curId = 0;
    for (let yards = 0; yards <= lengthYards; yards += 5) {
        const curYardLine = yards < midfield ? yards : lengthYards - yards;
        const stepsFromCenterFront = ((yards - midfield) / 5) * 8;
        // If the yard line is a multiple of 10 and not 0, label it
        const label =
            curYardLine !== 0 && curYardLine % 10 === 0
                ? curYardLine.toString()
                : undefined;

        xCheckpoints.push({
            id: curId++,
            name: `${curYardLine} yard line`,
            axis: "x",
            terseName: `${curYardLine.toString()}`,
            stepsFromCenterFront: stepsFromCenterFront,
            useAsReference: true,
            visible: true,
            fieldLabel: label,
        });
    }
    return xCheckpoints;
}

function createFootballFieldXCheckpointsWithEndZones(
    lengthYards = 100,
): Checkpoint[] {
    const xCheckpoints =
        createFootballFieldXCheckpointsWithoutEndZones(lengthYards);
    // End lines are 10 yards (16 steps) past the goal lines
    const endLineSteps = (lengthYards / 2 / 5) * 8 + 16;
    let maxId = Math.max(...xCheckpoints.map((cp) => cp.id)) + 1;
    xCheckpoints.push(
        {
            name: "end zone",
            axis: "x",
            stepsFromCenterFront: -endLineSteps,
            useAsReference: true,
            terseName: "EZ",
            visible: true,
            id: maxId++,
        },
        {
            name: "end zone",
            axis: "x",
            stepsFromCenterFront: endLineSteps,
            useAsReference: true,
            terseName: "EZ",
            visible: true,
            id: maxId++,
        },
    );

    return xCheckpoints;
}

/**
 * Get the coordinates for the yard numbers on a field.
 *
 * @param footballFieldType The type of football field. High school and college have the same yard number coordinates
 *                          while pro does not. So, the only distinction is between pro and non-pro.
 * @returns The coordinates for the yard numbers
 */
function getFootballYardNumberCoordinates(
    footballFieldType: "pro" | "non-pro",
): YardNumberCoordinates {
    switch (footballFieldType) {
        case "non-pro": {
            let coordinates: YardNumberCoordinates = {
                homeStepsFromFrontToOutside: 11.2,
                homeStepsFromFrontToInside: 14.4,
                awayStepsFromFrontToInside: 70.9333,
                awayStepsFromFrontToOutside: 74.1333,
            };
            return coordinates;
        }
        case "pro": {
            let coordinates: YardNumberCoordinates = {
                homeStepsFromFrontToOutside: 19.2,
                homeStepsFromFrontToInside: 22.4,
                awayStepsFromFrontToInside: 62.93,
                awayStepsFromFrontToOutside: 66.13,
            };
            return coordinates;
        }
        default:
            throw new Error(
                `football field ${footballFieldType} template not supported`,
            );
    }
}

/**
 * Yard numbers sit the same distance from the sideline as on other fields, so the away
 * side is measured back from the six-man back sideline.
 */
function getSixManYardNumberCoordinates(): YardNumberCoordinates {
    const {
        homeStepsFromFrontToOutside = 11.2,
        homeStepsFromFrontToInside = 14.4,
    } = getFootballYardNumberCoordinates("non-pro");
    return {
        homeStepsFromFrontToOutside,
        homeStepsFromFrontToInside,
        awayStepsFromFrontToInside:
            SIX_MAN_FIELD_WIDTH_STEPS - homeStepsFromFrontToInside,
        awayStepsFromFrontToOutside:
            SIX_MAN_FIELD_WIDTH_STEPS - homeStepsFromFrontToOutside,
    };
}

// Six-man
/**
 * @returns The y checkpoints for a UIL six-man field: 40 yards (64 steps) deep with hashes
 * 40 feet (21.33 steps) from each sideline. 0 is the front sideline.
 */
function createSixManFootballYCheckpoints(): Checkpoint[] {
    let curId = 0;
    return [
        {
            name: "front sideline",
            axis: "y",
            stepsFromCenterFront: 0,
            useAsReference: true,
            terseName: "FSL",
            visible: false,
            id: curId++,
        },
        {
            name: "six-man front hash",
            axis: "y",
            // NOTE - the actual distance is 21.33 steps (40 ft); like the high school
            // hashes, the grid uses the whole step
            stepsFromCenterFront: -SIX_MAN_HASH_STEPS_FROM_SIDELINE,
            useAsReference: true,
            terseName: "FH",
            visible: true,
            id: curId++,
        },
        {
            name: "six-man back hash",
            axis: "y",
            // NOTE - the actual distance is 42.67 steps
            stepsFromCenterFront: -(
                SIX_MAN_FIELD_WIDTH_STEPS - SIX_MAN_HASH_STEPS_FROM_SIDELINE
            ),
            useAsReference: true,
            terseName: "BH",
            visible: true,
            id: curId++,
        },
        {
            name: "back sideline",
            axis: "y",
            stepsFromCenterFront: -SIX_MAN_FIELD_WIDTH_STEPS,
            useAsReference: true,
            terseName: "BSL",
            visible: false,
            id: curId++,
        },
    ];
}

// High School
/**
 * @returns The y checkpoints for a high school football field.
 * 0 is the front sideline. To negative is the back sideline.
 */
function createHighSchoolFootballYCheckpoints(): Checkpoint[] {
    let curId = 0;
    const frontSideline: Checkpoint = {
        name: "front sideline",
        axis: "y",
        stepsFromCenterFront: 0,
        useAsReference: true,
        terseName: "FSL",
        visible: false,
        id: curId++,
    };
    const frontHash: Checkpoint = {
        name: "HS front hash",
        axis: "y",
        // NOTE - the actual amount of steps from the front sideline to the front hash is 28.44
        // It's fairly standard to just call it 28 steps
        stepsFromCenterFront: -28,
        useAsReference: true,
        terseName: "FH",
        visible: true,
        id: curId++,
    };
    const backHash: Checkpoint = {
        name: "HS back hash",
        axis: "y",
        // NOTE - the actual amount of steps from the front sideline to the back hash is 56.88
        stepsFromCenterFront: -56,
        useAsReference: true,
        terseName: "BH",
        visible: true,
        id: curId++,
    };
    const gridBackSideline: Checkpoint = {
        name: "grid back sideline",
        axis: "y",
        stepsFromCenterFront: -85,
        useAsReference: true,
        terseName: "grid:BSL",
        visible: false,
        id: curId++,
    };
    const realBackSideline: Checkpoint = {
        name: "real back sideline",
        axis: "y",
        stepsFromCenterFront: -85.33,
        useAsReference: false,
        terseName: "real:BSL",
        visible: false,
        id: curId++,
    };
    return [
        frontSideline,
        frontHash,
        backHash,
        gridBackSideline,
        realBackSideline,
    ];
}

// College
/**
 * @returns The y checkpoints for a college football field.
 * 0 is the front sideline. To negative is the back sideline.
 */
function createCollegeFootballYCheckpoints(): Checkpoint[] {
    let curId = 0;
    const frontSideline: Checkpoint = {
        name: "front sideline",
        axis: "y",
        stepsFromCenterFront: 0,
        useAsReference: true,
        terseName: "FSL",
        visible: false,
        id: curId++,
    };
    const frontHash: Checkpoint = {
        name: "NCAA front hash",
        axis: "y",
        stepsFromCenterFront: -32,
        useAsReference: true,
        terseName: "FH",
        visible: true,
        id: curId++,
    };
    const gridBackHash: Checkpoint = {
        name: "grid NCAA back hash",
        axis: "y",
        stepsFromCenterFront: -52,
        useAsReference: true,
        terseName: "grid:BH",
        visible: true,
        id: curId++,
    };
    const realBackHash: Checkpoint = {
        name: "real NCAA back hash",
        axis: "y",
        stepsFromCenterFront: -53.33,
        useAsReference: false,
        terseName: "real:BH",
        visible: true,
        id: curId++,
    };
    const gridBackSideline: Checkpoint = {
        name: "grid back sideline",
        axis: "y",
        stepsFromCenterFront: -85,
        useAsReference: true,
        terseName: "grid:BSL",
        visible: false,
        id: curId++,
    };
    const realBackSideline: Checkpoint = {
        name: "real back sideline",
        axis: "y",
        stepsFromCenterFront: -85.33,
        useAsReference: false,
        terseName: "real:BSL",
        visible: false,
        id: curId++,
    };
    return [
        frontSideline,
        frontHash,
        gridBackHash,
        realBackHash,
        gridBackSideline,
        realBackSideline,
    ];
}

// Pro

/**
 * @returns The y checkpoints for a pro football field.
 * 0 is the front sideline. To negative is the back sideline.
 */
function createProFootballYCheckpoints(): Checkpoint[] {
    let curId = 0;
    const frontSideline: Checkpoint = {
        name: "front sideline",
        axis: "y",
        stepsFromCenterFront: 0,
        useAsReference: true,
        terseName: "FSL",
        visible: false,
        id: curId++,
    };
    const frontHash: Checkpoint = {
        name: "NFL front hash",
        axis: "y",
        stepsFromCenterFront: -38, // note, it's actually 37.733 steps
        useAsReference: true,
        terseName: "FH",
        visible: true,
        id: curId++,
    };
    const gridBackHash: Checkpoint = {
        name: "NFL back hash",
        axis: "y",
        stepsFromCenterFront: -48, // note, it's actually 47.6 steps
        useAsReference: true,
        terseName: "BH",
        visible: true,
        id: curId++,
    };
    const gridBackSideline: Checkpoint = {
        name: "grid back sideline",
        axis: "y",
        stepsFromCenterFront: -85,
        useAsReference: true,
        terseName: "grid:BSL",
        visible: false,
        id: curId++,
    };
    const realBackSideline: Checkpoint = {
        name: "real back sideline",
        axis: "y",
        stepsFromCenterFront: -85.33,
        useAsReference: false,
        terseName: "real:BSL",
        visible: false,
        id: curId++,
    };
    return [
        frontSideline,
        frontHash,
        gridBackHash,
        gridBackSideline,
        realBackSideline,
    ];
}
