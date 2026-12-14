/**
 * The direction changes near the playhead, which the 3D View builds as the
 * playhead moves (`liveSites.ts`, fork #1682): a ring beside the settings
 * button while some are still to build, and the counts in Settings ›
 * Performers. Until a change is built, or when it can't be, its performers
 * snap into the new direction on the count.
 */
import { useTranslate } from "@tolgee/react";
import { ToggleButton } from "./Panel";
import {
    liveTotal,
    useLiveProgressStore,
} from "../performers/liveProgressStore";

/** A ring filled to `part` (0 to 1). */
function Ring({ part }: { part: number }) {
    const r = 6.5;
    const around = 2 * Math.PI * r;
    return (
        <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden>
            <circle
                cx={8}
                cy={8}
                r={r}
                fill="none"
                stroke="currentColor"
                strokeOpacity={0.25}
                strokeWidth={2.5}
            />
            <circle
                cx={8}
                cy={8}
                r={r}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.5}
                strokeLinecap="round"
                strokeDasharray={around}
                strokeDashoffset={around * (1 - part)}
                transform="rotate(-90 8 8)"
            />
        </svg>
    );
}

/** The ring: shown only while direction changes are still to build. */
export function DirectionChangeRing({ onOpen }: { onOpen: () => void }) {
    const { t } = useTranslate();
    const progress = useLiveProgressStore();
    if (progress.waiting === 0) return null;
    const total = liveTotal(progress);
    const done = total - progress.waiting;
    const label = t("view3d.directionChanges.buildingNear", {
        done: done.toLocaleString(),
        total: total.toLocaleString(),
    });
    return (
        <ToggleButton
            onClick={onOpen}
            icon={<Ring part={total > 0 ? done / total : 0} />}
            label={label}
            tooltip={label}
            hint={t("view3d.directionChanges.snapUntilBuilt")}
            iconOnly
            testId="view3d-direction-change-ring"
        />
    );
}

/** One line of the status: what it counts, and how many. */
function Count({ label, value }: { label: string; value: number }) {
    return (
        <>
            <dt className="text-text/60">{label}</dt>
            <dd className="text-right tabular-nums">
                {value.toLocaleString()}
            </dd>
        </>
    );
}

/** Settings › Performers: how many near the playhead are built, and how many snap. */
export function DirectionChangeStatus() {
    const { t } = useTranslate();
    const progress = useLiveProgressStore();
    const total = liveTotal(progress);
    if (total === 0) return null;
    const done = total - progress.waiting;
    return (
        <div
            className="flex flex-col gap-8"
            data-testid="view3d-direction-change-status"
        >
            <div className="flex items-baseline justify-between gap-12">
                <span className="text-body">
                    {t("view3d.directionChanges.title")}
                </span>
                {progress.waiting > 0 && (
                    <span className="text-sub text-text/60 tabular-nums">
                        {t("view3d.directionChanges.progress", {
                            done: done.toLocaleString(),
                            total: total.toLocaleString(),
                        })}
                    </span>
                )}
            </div>
            {progress.waiting > 0 && (
                <div className="bg-text/10 h-4 overflow-hidden rounded-full">
                    <div
                        className="bg-accent h-full rounded-full"
                        style={{ width: `${(done / total) * 100}%` }}
                    />
                </div>
            )}
            <p className="text-sub text-text/60">
                {t("view3d.directionChanges.nearNote")}
            </p>
            <dl className="text-sub grid grid-cols-[1fr_auto] gap-x-12 gap-y-2">
                <Count
                    label={t("view3d.directionChanges.built")}
                    value={progress.built}
                />
                {progress.waiting > 0 && (
                    <Count
                        label={t("view3d.directionChanges.toBuild")}
                        value={progress.waiting}
                    />
                )}
                {progress.failed > 0 && (
                    <Count
                        label={t("view3d.directionChanges.cantBuild")}
                        value={progress.failed}
                    />
                )}
                {progress.noRoom > 0 && (
                    <Count
                        label={t("view3d.directionChanges.noRoom")}
                        value={progress.noRoom}
                    />
                )}
            </dl>
            {progress.waiting + progress.failed + progress.noRoom > 0 && (
                <p className="text-sub text-text/60">
                    {t("view3d.directionChanges.snapNote")}
                </p>
            )}
        </div>
    );
}
