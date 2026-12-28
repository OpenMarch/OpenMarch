import { useState } from "react";
import { useTranslate } from "@tolgee/react";
import { toast } from "sonner";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
} from "@openmarch/ui";
import { currentShortcutOS } from "@/shortcuts/platform";
import { fileErrorKey } from "@/shortcuts/shortcutsFileErrors";
import { OS_NAMES } from "@/shortcuts/reserved";
import {
    parseShortcutsFile,
    sameOverrides,
    serializeShortcutsFile,
    type ShortcutsFileProblem,
    type ShortcutsImport,
} from "@/shortcuts/shortcutsFile";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";

const PROBLEM_KEYS: Readonly<Record<ShortcutsFileProblem, string>> = {
    tooLarge: "settings.shortcuts.importNotShortcuts",
    notJson: "settings.shortcuts.importNotShortcuts",
    wrongShape: "settings.shortcuts.importNotShortcuts",
    newerVersion: "settings.shortcuts.importNewer",
};

/**
 * Export… and Import… for Settings › Keyboard shortcuts (fork #1497, ADR 0024): saves the
 * changed shortcuts to a file, and replaces them with a file's after saying what will change.
 */
export default function ShortcutsFileActions({
    onImported,
}: {
    /** After an import replaced the overrides, for the page to drop what it was showing */
    onImported?: () => void;
}) {
    const { t } = useTranslate();
    const overrides = useShortcutOverridesStore((state) => state.overrides);
    const replaceAll = useShortcutOverridesStore((state) => state.replaceAll);
    const [busy, setBusy] = useState(false);
    const [pending, setPending] = useState<ShortcutsImport | null>(null);
    const os = currentShortcutOS();

    /** A failure toast, with the reason in plain words under it when there is one (never a path) */
    const failed = (key: string, reason?: string) =>
        toast.error(
            t(key),
            reason ? { description: t(fileErrorKey(reason)) } : undefined,
        );

    const exportFile = async () => {
        setBusy(true);
        try {
            const result = await window.electron.saveShortcutsFile(
                serializeShortcutsFile(overrides),
            );
            if (result.status === "saved")
                toast.success(
                    t("settings.shortcuts.exported", { name: result.name }),
                );
            else if (result.status === "failed")
                failed("settings.shortcuts.exportFailed", result.reason);
            else if (result.status === "refused")
                failed("settings.shortcuts.exportFailed");
        } catch {
            failed("settings.shortcuts.exportFailed");
        } finally {
            setBusy(false);
        }
    };

    const importFile = async () => {
        setBusy(true);
        try {
            const result = await window.electron.openShortcutsFile();
            if (result.status === "cancelled") return;
            if (result.status === "failed") {
                failed("settings.shortcuts.importReadFailed", result.reason);
                return;
            }
            if (result.status === "refused") {
                toast.error(
                    t("settings.shortcuts.importNotShortcuts", {
                        name: result.name,
                    }),
                );
                return;
            }
            const parsed = parseShortcutsFile(result.text, os);
            if (!parsed.ok) {
                toast.error(
                    t(PROBLEM_KEYS[parsed.problem], { name: result.name }),
                );
                return;
            }
            // Nothing would change: say so rather than ask
            if (sameOverrides(parsed.imported.overrides, overrides)) {
                toast.info(
                    t("settings.shortcuts.importNoChange", {
                        name: result.name,
                    }),
                );
                return;
            }
            setPending(parsed.imported);
        } catch {
            failed("settings.shortcuts.importReadFailed");
        } finally {
            setBusy(false);
        }
    };

    // The same number the title asks about and the toast reports
    const incoming = pending ? Object.keys(pending.overrides).length : 0;
    const current = Object.keys(overrides).length;
    // The file changes nothing here: empty, or everything in it was skipped or matches the defaults
    const resets = pending !== null && incoming === 0;
    const fileEmpty = pending?.inFile === 0;

    const confirmImport = () => {
        if (!pending) return;
        replaceAll(pending.overrides);
        setPending(null);
        onImported?.();
        toast.success(t("settings.shortcuts.imported", { count: incoming }));
    };

    return (
        <>
            <Button
                variant="secondary"
                size="compact"
                className="shrink-0 whitespace-nowrap"
                disabled={busy}
                onClick={() => void importFile()}
            >
                {t("settings.shortcuts.import")}
            </Button>
            <Button
                variant="secondary"
                size="compact"
                className="shrink-0 whitespace-nowrap"
                disabled={busy}
                onClick={() => void exportFile()}
            >
                {t("settings.shortcuts.export")}
            </Button>

            <AlertDialog
                open={pending !== null}
                onOpenChange={(open) => !open && setPending(null)}
            >
                <AlertDialogContent>
                    <AlertDialogTitle>
                        {resets
                            ? t("settings.shortcuts.importTitleReset")
                            : t("settings.shortcuts.importTitle", {
                                  count: incoming,
                              })}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="flex flex-col gap-8">
                        {resets ? (
                            <p>
                                {t(
                                    fileEmpty
                                        ? "settings.shortcuts.importEmpty"
                                        : "settings.shortcuts.importNothingUsable",
                                    { count: current },
                                )}
                            </p>
                        ) : (
                            current > 0 && (
                                <p>
                                    {t("settings.shortcuts.importReplaces", {
                                        count: current,
                                    })}
                                </p>
                            )
                        )}
                        {pending && pending.unknownIds.length > 0 && (
                            <p>
                                {t("settings.shortcuts.importUnknown", {
                                    count: pending.unknownIds.length,
                                })}
                            </p>
                        )}
                        {pending && pending.reserved.length > 0 && (
                            <p>
                                {t("settings.shortcuts.importReserved", {
                                    count: pending.reserved.length,
                                    os: OS_NAMES[os],
                                })}
                            </p>
                        )}
                        {pending && pending.unreadable.length > 0 && (
                            <p>
                                {t("settings.shortcuts.importUnreadable", {
                                    count: pending.unreadable.length,
                                })}
                            </p>
                        )}
                        {pending && pending.conflicts.length > 0 && (
                            <p>
                                {t("settings.shortcuts.importConflicts", {
                                    count: pending.conflicts.length,
                                })}
                            </p>
                        )}
                    </AlertDialogDescription>
                    <div className="flex justify-end gap-8">
                        <AlertDialogCancel>
                            <Button variant="secondary" size="compact">
                                {t("settings.shortcuts.importCancel")}
                            </Button>
                        </AlertDialogCancel>
                        <AlertDialogAction>
                            <Button size="compact" onClick={confirmImport}>
                                {t(
                                    resets
                                        ? "settings.shortcuts.importConfirmReset"
                                        : "settings.shortcuts.importConfirm",
                                )}
                            </Button>
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
}
