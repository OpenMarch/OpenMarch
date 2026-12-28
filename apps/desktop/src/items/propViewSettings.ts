/**
 * The Props panel's choices for single props (`hiddenPropIds` and `propNameOverrides` in
 * `UiSettingsStore`) live on this computer, not in the show. Row ids alone can't name a prop there:
 * every show numbers its own from 1, and a deleted prop's number goes to the next one drawn. When
 * the prop was made tells them apart, and stays with it through edits, undo and copies of the file.
 */
interface KeyedItem {
    readonly id: number;
    readonly created_at: string;
}

/** What a prop's settings are saved under */
export const propViewKey = ({ id, created_at }: KeyedItem): string =>
    `${id}@${created_at}`;

/** Whether `key` is one `propViewKey` made, not a bare row id from an older version */
export const isPropViewKey = (key: string): boolean => /^\d+@./.test(key);

export const isPropHidden = (
    hiddenPropIds: Readonly<Record<string, boolean>>,
    item: KeyedItem,
): boolean => hiddenPropIds[propViewKey(item)] === true;
