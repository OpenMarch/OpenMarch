import {
    formatBinding,
    formatBindingKeys,
    formatModifier,
    type Modifier,
} from "./bindings";
import { getActionDefinition, type ActionId } from "./definitions";
import { getEffectiveBindings, type ShortcutOverrides } from "./keymap";
import { isMacPlatform } from "./platform";
import { holdTerms } from "@/timeline/holdTerms";

export type Translate = (
    key: string,
    params?: Record<string, string | number>,
) => string;

export function getActionLabel(id: ActionId, t: Translate): string {
    const def = getActionDefinition(id);
    const base = def.labelHoldTerms
        ? t(def.labelKey, { ...holdTerms() })
        : def.labelItemKey
          ? t(def.labelKey, { item: t(def.labelItemKey) })
          : t(def.labelKey);
    return def.labelSuffixKey
        ? t("actions.labelWithVariant", {
              label: base,
              variant: t(def.labelSuffixKey),
          })
        : base;
}

export function getActionShortcutLabel(
    id: ActionId,
    {
        overrides,
        isMac = isMacPlatform(),
    }: { overrides?: ShortcutOverrides; isMac?: boolean } = {},
): string | undefined {
    const [first] = getEffectiveBindings(id, overrides, undefined, isMac);
    return first ? formatBinding(first, isMac) : undefined;
}

/** The first binding split into keycaps, e.g. ["⌘", "K"]. */
export function getActionShortcutKeys(
    id: ActionId,
    {
        overrides,
        isMac = isMacPlatform(),
    }: { overrides?: ShortcutOverrides; isMac?: boolean } = {},
): string[] | undefined {
    const [first] = getEffectiveBindings(id, overrides, undefined, isMac);
    return first ? formatBindingKeys(first, isMac) : undefined;
}

/** A modifier held on its own, e.g. "⇧" on a Mac or "Shift" elsewhere. */
export function getModifierLabel(
    modifier: Modifier,
    isMac: boolean = isMacPlatform(),
): string {
    return formatModifier(modifier, isMac);
}
