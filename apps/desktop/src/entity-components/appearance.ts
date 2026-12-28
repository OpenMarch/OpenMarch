import { sqliteTable } from "drizzle-orm/sqlite-core";
import { appearance_columns } from "../../electron/database/migrations/schema";
import { InferSelectModel } from "drizzle-orm";
import { FieldTheme, RgbaColor, rgbaToString } from "@openmarch/core";

/** OpenMarch schema rgba format (no spaces after commas). */
export const rgbaToSchemaString = (color: RgbaColor): string =>
    `rgba(${color.r},${color.g},${color.b},${color.a})`;

/** Fully resolved performer appearance for OpenMarch schema export. */
export type ResolvedPerformerAppearance = {
    fillRgba: string;
    strokeRgba: string;
    strokeWidth: number;
    visible: boolean;
    textVisible: boolean;
    shape: "circle" | "square" | "triangle" | "cross";
};

/** a table that is used to infer the type of the appearance columns. Do not export this table. */
const fakeAppearanceTable = sqliteTable("fake_appearance_table", {
    ...appearance_columns,
});

/** Definition of a marcher appearance exactly as it is stored in the database. */
export type AppearanceComponentRaw = InferSelectModel<
    typeof fakeAppearanceTable
>;

// Parse rgba(0, 0, 0, 1) string color to RGBA color
function parseRgbaColor(colorStr: string): RgbaColor {
    // Extract r, g, b, a values from rgba string
    const match = colorStr.match(
        /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*(\d*\.?\d+))?\)/,
    );
    if (match) {
        return {
            r: parseInt(match[1], 10),
            g: parseInt(match[2], 10),
            b: parseInt(match[3], 10),
            a: match[4] ? parseFloat(match[4]) : 1,
        };
    }
    // Default fallback color
    return { r: 0, g: 0, b: 0, a: 1 };
}

/** Parsed definition of a marcher appearance. The colors are parsed and integers are converted to booleans. */
export type AppearanceComponent = Omit<
    AppearanceComponentRaw,
    "fill_color" | "outline_color" | "visible" | "label_visible"
> & {
    fill_color: RgbaColor | null;
    outline_color: RgbaColor | null;
    visible: boolean;
    label_visible: boolean;
};

/** Definition of a marcher appearance, with all of the non-required fields optional */
export type AppearanceComponentOptional = Pick<
    AppearanceComponent,
    "visible" | "label_visible"
> &
    Partial<AppearanceComponent>;

/** Definition of a marcher appearance, with all of the non-required fields optional */
export type AppearanceComponentRawOptional = Pick<
    AppearanceComponentRaw,
    "visible" | "label_visible"
> &
    Partial<AppearanceComponentRaw>;

/**
 * Converts a raw appearance model from the database to a parsed appearance model.
 *
 * @param appearance - The raw appearance model from the database.
 * @returns The parsed appearance model.
 */
export const appearanceModelRawToParsed = (
    appearance: AppearanceComponentRaw,
): AppearanceComponent => {
    return {
        ...appearance,
        fill_color: appearance.fill_color
            ? parseRgbaColor(appearance.fill_color)
            : null,
        outline_color: appearance.outline_color
            ? parseRgbaColor(appearance.outline_color)
            : null,
        visible: appearance.visible === 1,
        label_visible: appearance.label_visible === 1,
    };
};

/**
 * Converts a parsed appearance model to a raw appearance model.
 *
 * @param appearance - The parsed appearance model.
 * @returns The raw appearance model.
 */
export const appearanceModelParsedToRaw = (
    appearance: AppearanceComponent,
): AppearanceComponentRaw => {
    return {
        ...appearance,
        fill_color: appearance.fill_color
            ? rgbaToString(appearance.fill_color)
            : null,
        outline_color: appearance.outline_color
            ? rgbaToString(appearance.outline_color)
            : null,
        visible: appearance.visible ? 1 : 0,
        label_visible: appearance.label_visible ? 1 : 0,
    };
};

export const appearanceModelParsedToRawOptional = (
    appearance: AppearanceComponentOptional,
): AppearanceComponentRawOptional => {
    const output: AppearanceComponentRawOptional = {
        ...appearance,
        visible: appearance.visible ? 1 : 0,
        label_visible: appearance.label_visible ? 1 : 0,
    } as AppearanceComponentRawOptional;

    if (appearance.fill_color != null) {
        output.fill_color = rgbaToString(appearance.fill_color);
    }
    if (appearance.outline_color != null) {
        output.outline_color = rgbaToString(appearance.outline_color);
    }

    return output;
};

/**
 * Determines if an appearance entity is hidden given a list of appearances.
 *
 * If the first appearance is visible, consider that ignored and check the second appearance.
 * This is because the individual appearance settings will almost always be visible.
 *
 * @param appearancesInput - A single appearance or array of appearances in priority order (highest priority first)
 * @returns
 */
export function appearanceIsHidden(
    appearancesInput:
        | Pick<AppearanceComponentOptional, "visible">[]
        | Pick<AppearanceComponentOptional, "visible">,
): boolean {
    const appearances = Array.isArray(appearancesInput)
        ? appearancesInput
        : [appearancesInput];

    let visible: boolean;
    if (appearances.length > 0)
        if (appearances.length > 1 && appearances[0].visible) {
            // If there is more than one appearance, and the marcherPage appearance is true, use the next one
            // This is because the marcherPage will almost always be visible
            visible = appearances[1].visible;
        } else {
            visible = appearances[0].visible;
        }
    else visible = true;

    return !visible;
}

const getFirstAppearanceValue = <K extends keyof AppearanceComponentOptional>(
    appearances: AppearanceComponentOptional[],
    key: K,
): AppearanceComponentOptional[K] | null => {
    for (const appearance of appearances) {
        if (appearance[key] != null) {
            return appearance[key];
        }
    }
    return null;
};

/**
 * Numbers show only when the marcher does and nothing in the stack hides them. A style's T is
 * only on or off, and on is what a new tag appearance has, so it never overrides an off below it,
 * however many tags there are.
 */
const resolveLabelVisibleFromStack = (
    appearances: AppearanceComponentOptional[],
    visible: boolean,
): boolean =>
    visible && appearances.every((appearance) => appearance.label_visible);

const shapeTypeToSchemaShape = (
    shapeType: string | null | undefined,
): ResolvedPerformerAppearance["shape"] => {
    if (shapeType === "x") {
        return "cross";
    }
    if (
        shapeType === "circle" ||
        shapeType === "square" ||
        shapeType === "triangle"
    ) {
        return shapeType;
    }
    return "circle";
};

/** How a marcher is drawn on the field: its resolved appearance with the colors as values. */
export type MarcherLook = {
    visible: boolean;
    labelVisible: boolean;
    shape: ResolvedPerformerAppearance["shape"];
    fill: RgbaColor;
    outline: RgbaColor;
    /** An X has no fill area: it's drawn in the outline color when that shows, else the fill */
    crossColor: RgbaColor;
};

/**
 * A marcher's look from its appearance stack (highest priority first): each value from the first
 * appearance that sets it, else the field theme, except drill numbers, which show only if no
 * appearance hides them. The one resolver: `resolveAppearanceFromStack`, the drill-chart export
 * and the three.js field all use it, so they draw the same look.
 */
export function resolveMarcherLook(
    appearancesInput:
        | AppearanceComponentOptional
        | AppearanceComponentOptional[],
    fieldTheme: FieldTheme,
): MarcherLook {
    const appearances = Array.isArray(appearancesInput)
        ? appearancesInput
        : [appearancesInput];
    const visible = !appearanceIsHidden(appearances);
    const outlineValue = getFirstAppearanceValue(appearances, "outline_color");
    const fill =
        getFirstAppearanceValue(appearances, "fill_color") ||
        fieldTheme.defaultMarcher.fill;
    const outline = outlineValue || fieldTheme.defaultMarcher.outline;
    const shapeType = getFirstAppearanceValue(appearances, "shape_type");
    return {
        visible,
        labelVisible: resolveLabelVisibleFromStack(appearances, visible),
        shape: shapeTypeToSchemaShape(shapeType ?? "circle"),
        fill,
        outline,
        crossColor: outlineValue && outlineValue.a > 0.1 ? outline : fill,
    };
}

/**
 * Resolves a cascade of appearances into a fully defined OpenMarch performer appearance
 * ({@link resolveMarcherLook}, with the colors as schema strings).
 */
export function resolveAppearanceFromStack(
    appearancesInput:
        | AppearanceComponentOptional
        | AppearanceComponentOptional[],
    fieldTheme: FieldTheme,
): ResolvedPerformerAppearance {
    const look = resolveMarcherLook(appearancesInput, fieldTheme);
    return {
        fillRgba: rgbaToSchemaString(look.fill),
        strokeRgba: rgbaToSchemaString(look.outline),
        strokeWidth: 1,
        visible: look.visible,
        textVisible: look.labelVisible,
        shape: look.shape,
    };
}
