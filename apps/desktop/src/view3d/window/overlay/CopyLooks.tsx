/**
 * What copying looks from another show would change, before anything does
 * (`core/marchers/copyLooks.ts`): each performer now and after, who stays the
 * same, and who isn't in that show. Copying is one undo step.
 */
import { useMemo, useState } from "react";
import { useTranslate } from "@tolgee/react";
import { ArrowLeftIcon, ArrowRightIcon } from "@phosphor-icons/react";
import { Button, Checkbox } from "@openmarch/ui";
import {
    copyChange,
    planCopy,
    type ShowLooks,
} from "@/view3d/core/marchers/copyLooks";
import type { PerformerBody } from "@/view3d/core/marchers/looks";
import type { LooksRow } from "./looksRows";
import { usePortrait } from "./portraits";

/** Drill numbers named before "and more". */
const NAMED = 8;

export function CopyLooks({
    rows,
    source,
    onDone,
}: {
    rows: LooksRow[];
    source: ShowLooks;
    onDone: () => void;
}) {
    const { t } = useTranslate();
    const [replace, setReplace] = useState(false);
    const plan = useMemo(
        () =>
            planCopy(
                rows.map(({ id, label, picks }) => ({
                    id,
                    drillNumber: label,
                    picks,
                })),
                source.performers,
            ),
        [rows, source],
    );
    const byId = new Map(rows.map((row) => [row.id, row]));
    const edited = plan.changes.filter((row) => row.edited).length;
    const copying = plan.changes.filter((row) => replace || !row.edited);
    const missing = plan.missing.map((id) => byId.get(id)!.label);
    const matched = plan.changes.length + plan.same.length > 0;
    return (
        <div className="flex flex-col gap-16" data-testid="view3d-copy-looks">
            <div className="flex items-center gap-6">
                <button
                    type="button"
                    onClick={onDone}
                    aria-label={t("view3d.people.copy.back")}
                    className="rounded-4 hover:bg-text/10 focus-visible:ring-accent flex size-28 shrink-0 items-center justify-center outline-hidden focus-visible:ring-2"
                >
                    <ArrowLeftIcon size={16} />
                </button>
                <h3 className="text-body min-w-0 truncate font-medium">
                    {t("view3d.people.copy.title", { show: source.name })}
                </h3>
            </div>
            <div className="flex flex-col gap-4">
                <p className="text-body" role="status">
                    {matched
                        ? t("view3d.people.copy.changes", {
                              count: copying.length,
                          })
                        : t("view3d.people.copy.noMatch")}
                </p>
                {matched && plan.same.length > 0 && (
                    <p className="text-sub text-text/60">
                        {t("view3d.people.copy.same", {
                            count: plan.same.length,
                        })}
                    </p>
                )}
                {matched && missing.length > 0 && (
                    <p className="text-sub text-text/60">
                        {missing.length > NAMED
                            ? t("view3d.people.copy.missingMore", {
                                  names: missing.slice(0, NAMED).join(", "),
                                  count: missing.length - NAMED,
                              })
                            : t("view3d.people.copy.missing", {
                                  names: missing.join(", "),
                              })}
                    </p>
                )}
            </div>
            {edited > 0 && (
                <label className="text-body flex cursor-pointer items-center gap-8">
                    <Checkbox
                        checked={replace}
                        onCheckedChange={(on) => setReplace(on === true)}
                        data-testid="view3d-copy-looks-replace"
                    />
                    {t("view3d.people.copy.replace", { count: edited })}
                </label>
            )}
            {copying.length > 0 && (
                <ul className="border-stroke rounded-6 grid max-h-[20rem] shrink-0 grid-cols-2 gap-4 overflow-y-auto border p-8">
                    {copying.map(({ id, after }) => {
                        const row = byId.get(id)!;
                        return (
                            <BeforeAfter
                                key={id}
                                label={row.label}
                                hat={!row.showsHair}
                                before={row.body}
                                after={row.bodyWith(after)}
                            />
                        );
                    })}
                </ul>
            )}
            <div className="flex gap-6">
                <Button
                    size="compact"
                    disabled={copying.length === 0}
                    onClick={() => {
                        window.view3d.requestPeopleChange(copyChange(copying));
                        onDone();
                    }}
                    data-testid="view3d-copy-looks-apply"
                >
                    {t("view3d.people.copy.apply")}
                </Button>
                <Button variant="secondary" size="compact" onClick={onDone}>
                    {t("view3d.people.copy.cancel")}
                </Button>
            </div>
        </div>
    );
}

function BeforeAfter({
    label,
    hat,
    before,
    after,
}: {
    label: string;
    hat: boolean;
    before: PerformerBody;
    after: PerformerBody;
}) {
    const { t } = useTranslate();
    // The pictures show hair and skin only
    const samePicture =
        before.skinTone === after.skinTone &&
        (hat ||
            (before.hair!.style === after.hair!.style &&
                before.hair!.color === after.hair!.color));
    return (
        <li className="rounded-4 bg-text/5 flex min-w-0 flex-col items-center pb-2">
            <div className="flex w-full items-center justify-center gap-2">
                <Portrait body={before} hat={hat} />
                <ArrowRightIcon size={12} className="shrink-0" aria-hidden />
                <Portrait body={after} hat={hat} />
            </div>
            <span className="text-sub w-full truncate px-2 text-center">
                {samePicture
                    ? t("view3d.people.copy.bodyOnly", { name: label })
                    : label}
            </span>
        </li>
    );
}

function Portrait({ body, hat }: { body: PerformerBody; hat: boolean }) {
    const src = usePortrait(
        hat ? "crop" : body.hair!.style,
        body.hair!.color,
        body.skinTone,
    );
    return src ? (
        <img src={src} alt="" className="size-48" />
    ) : (
        <span className="size-48" />
    );
}
