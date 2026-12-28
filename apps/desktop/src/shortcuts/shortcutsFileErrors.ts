/**
 * Plain words for why a shortcuts file couldn't be saved or read (fork #1497). The main process
 * and the web handlers pass back a system error code ("EACCES") or a fixed word as the reason
 * (`failureReason`); this picks the sentence for it. Anything unlisted gets the generic one.
 */

export const FILE_ERROR_FALLBACK_KEY = "settings.shortcuts.fileError.unknown";

const FILE_ERROR_KEYS: Readonly<Record<string, string>> = {
    EACCES: "settings.shortcuts.fileError.permission",
    EPERM: "settings.shortcuts.fileError.permission",
    ENOENT: "settings.shortcuts.fileError.missing",
    ENOTDIR: "settings.shortcuts.fileError.missing",
    ENOSPC: "settings.shortcuts.fileError.diskFull",
    EDQUOT: "settings.shortcuts.fileError.diskFull",
    EROFS: "settings.shortcuts.fileError.readOnly",
    EISDIR: "settings.shortcuts.fileError.folder",
    EBUSY: "settings.shortcuts.fileError.busy",
    ETXTBSY: "settings.shortcuts.fileError.busy",
    EMFILE: "settings.shortcuts.fileError.tooManyOpen",
    ENFILE: "settings.shortcuts.fileError.tooManyOpen",
    ENAMETOOLONG: "settings.shortcuts.fileError.nameTooLong",
    EIO: "settings.shortcuts.fileError.disk",
};

/** The i18n key of the plain sentence for a failure's `reason` */
export function fileErrorKey(reason: string): string {
    return Object.hasOwn(FILE_ERROR_KEYS, reason)
        ? FILE_ERROR_KEYS[reason]
        : FILE_ERROR_FALLBACK_KEY;
}
