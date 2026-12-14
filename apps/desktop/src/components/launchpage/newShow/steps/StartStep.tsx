import { T, useTranslate } from "@tolgee/react";
import {
    DownloadSimpleIcon,
    FileArrowDownIcon,
    FileIcon,
} from "@phosphor-icons/react";
import { useRef, type KeyboardEvent } from "react";
import type { NewShowSetupMode, NewShowStartData } from "../../newShowTypes";
import { WIZARD_AUTOFOCUS } from "../wizardKeys";
import clsx from "clsx";
import {
    DrillImportPreviewBadge,
    DrillImportPreviewNote,
} from "@/drillImport/DrillImportPreview";

interface StartStepProps {
    start: NewShowStartData | null;
    importedSourcePath?: string;
    importedPerformerCount?: number;
    onStartBlank: () => void;
    /** Resolves true once a file is chosen and read */
    onImportPrevious: () => Promise<boolean>;
    /** Resolves true once a file is chosen and read */
    onImportDrill: () => Promise<boolean>;
    /** Goes on to the next step, once the way to start is chosen */
    onContinue: () => void;
    drillSourcePath?: string;
    drillPerformerCount?: number;
    drillSetCount?: number;
    isImporting?: boolean;
}

export default function StartStep({
    start,
    importedSourcePath,
    importedPerformerCount,
    onStartBlank,
    onImportPrevious,
    onImportDrill,
    onContinue,
    drillSourcePath,
    drillPerformerCount,
    drillSetCount,
    isImporting = false,
}: StartStepProps) {
    const { t } = useTranslate();
    const selectedMode = start?.mode;
    const sourceName = importedSourcePath?.split(/[\\/]/).pop();
    const drillName = drillSourcePath?.split(/[\\/]/).pop();

    const cardsRef = useRef<HTMLDivElement>(null);

    /**
     * The cards are one choice, a radio group with one tab stop: the arrow keys move between
     * them, Space chooses one, and Enter chooses it and goes on (for a file, once it's picked),
     * as Return does in a template picker. Enter on the card already chosen just goes on: it
     * doesn't ask for the file again. The arrows move focus without choosing, since choosing an
     * import opens a file picker.
     */
    const handleCardKeyDown = (
        event: KeyboardEvent<HTMLDivElement>,
        mode: NewShowSetupMode,
        choose: () => boolean | Promise<boolean>,
    ) => {
        if (isImporting) {
            if (event.key === "Enter") event.stopPropagation();
            return;
        }
        const cards = [
            ...(cardsRef.current?.querySelectorAll<HTMLElement>(
                "[data-start-card]",
            ) ?? []),
        ];
        const index = cards.indexOf(event.currentTarget);
        const moveTo =
            event.key === "ArrowDown" || event.key === "ArrowRight"
                ? index + 1
                : event.key === "ArrowUp" || event.key === "ArrowLeft"
                  ? index - 1
                  : event.key === "Home"
                    ? 0
                    : event.key === "End"
                      ? cards.length - 1
                      : null;
        if (moveTo !== null) {
            event.preventDefault();
            cards[Math.min(Math.max(moveTo, 0), cards.length - 1)]?.focus();
            return;
        }
        if (event.key === " ") {
            event.preventDefault();
            void choose();
            return;
        }
        if (event.key !== "Enter") return;
        event.preventDefault();
        // The card handles its own Enter: the dialog's Enter (go on) mustn't run as well
        event.stopPropagation();
        if (event.repeat) return;
        if (selectedMode === mode) {
            onContinue();
            return;
        }
        void Promise.resolve(choose()).then((chosen) => {
            if (chosen) onContinue();
        });
    };
    const chooseBlank = () => {
        onStartBlank();
        return true;
    };
    // The chosen card, or the first, is the group's one tab stop, and the step opens on it
    const cardProps = (mode: NewShowSetupMode) => {
        const isStop = (selectedMode ?? "blank") === mode;
        return {
            role: "radio",
            "aria-checked": selectedMode === mode,
            "aria-disabled": isImporting || undefined,
            tabIndex: isStop && !isImporting ? 0 : -1,
            "data-start-card": "",
            ...(isStop ? { [WIZARD_AUTOFOCUS]: "" } : {}),
        } as const;
    };

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-12">
            <div
                ref={cardsRef}
                role="radiogroup"
                aria-label={t("launchpage.newShow.steps.start.title")}
                className="flex flex-col gap-12"
            >
                <div
                    className={clsx(
                        "rounded-6 focus-visible:ring-accent h-auto justify-start gap-12 border p-16 text-left outline-hidden focus-visible:ring-2",
                        selectedMode === "blank"
                            ? "bg-accent/20 border-accent"
                            : "bg-fg-2 border-stroke",
                        isImporting
                            ? "pointer-events-none opacity-50"
                            : "cursor-pointer",
                    )}
                    {...cardProps("blank")}
                    onClick={isImporting ? undefined : onStartBlank}
                    onKeyDown={(e) =>
                        handleCardKeyDown(e, "blank", chooseBlank)
                    }
                >
                    <span className="flex items-center gap-8">
                        <FileIcon size={28} />
                        <span className="text-h5 font-bold">
                            <T keyName="launchpage.newShow.steps.start.blank" />
                        </span>
                    </span>
                    <span className="text-text/70 text-body font-normal">
                        <T keyName="launchpage.newShow.steps.start.blankDescription" />
                    </span>
                </div>
                <div
                    className={clsx(
                        "rounded-6 focus-visible:ring-accent h-auto justify-start gap-12 border p-16 text-left outline-hidden focus-visible:ring-2",
                        selectedMode === "importPrevious"
                            ? "bg-accent/20 border-accent"
                            : "bg-fg-2 border-stroke",
                        isImporting
                            ? "pointer-events-none opacity-50"
                            : "cursor-pointer",
                    )}
                    {...cardProps("importPrevious")}
                    onClick={
                        isImporting ? undefined : () => void onImportPrevious()
                    }
                    onKeyDown={(e) =>
                        handleCardKeyDown(e, "importPrevious", onImportPrevious)
                    }
                >
                    <span className="flex items-center gap-8">
                        <DownloadSimpleIcon size={28} />
                        <span className="text-h5 font-bold">
                            <T keyName="launchpage.newShow.steps.start.importPrevious" />
                        </span>
                    </span>
                    <span className="text-text/70 text-body font-normal">
                        {sourceName
                            ? t(
                                  "launchpage.newShow.steps.start.importSummary",
                                  {
                                      fileName: sourceName,
                                      count: importedPerformerCount ?? 0,
                                  },
                              )
                            : t(
                                  "launchpage.newShow.steps.start.importPreviousDescription",
                              )}
                    </span>
                </div>
                <div
                    className={clsx(
                        "rounded-6 focus-visible:ring-accent h-auto justify-start gap-12 border p-16 text-left outline-hidden focus-visible:ring-2",
                        selectedMode === "importDrill"
                            ? "bg-accent/20 border-accent"
                            : "bg-fg-2 border-stroke",
                        isImporting
                            ? "pointer-events-none opacity-50"
                            : "cursor-pointer",
                    )}
                    {...cardProps("importDrill")}
                    onClick={
                        isImporting ? undefined : () => void onImportDrill()
                    }
                    onKeyDown={(e) =>
                        handleCardKeyDown(e, "importDrill", onImportDrill)
                    }
                >
                    <span className="flex items-center gap-8">
                        <FileArrowDownIcon size={28} />
                        <span className="text-h5 font-bold">
                            <T keyName="launchpage.newShow.steps.start.importDrill" />
                        </span>
                        <DrillImportPreviewBadge />
                    </span>
                    <span className="text-text/70 text-body font-normal">
                        {drillName
                            ? t(
                                  "launchpage.newShow.steps.start.importDrillSummary",
                                  {
                                      fileName: drillName,
                                      performers: drillPerformerCount ?? 0,
                                      sets: drillSetCount ?? 0,
                                  },
                              )
                            : t(
                                  "launchpage.newShow.steps.start.importDrillDescription",
                              )}
                    </span>
                </div>
            </div>
            {/* Beside the tile, not in it: the tile is a radio and the note has a link */}
            {selectedMode === "importDrill" && drillName && (
                <DrillImportPreviewNote />
            )}
        </div>
    );
}
