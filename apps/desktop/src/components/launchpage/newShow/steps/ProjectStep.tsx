import { useCallback, useEffect, useRef, useState } from "react";
import { Input, Button, WarningNote } from "@openmarch/ui";
import { WizardFormField } from "@/components/ui/FormField";
import { T, useTranslate } from "@tolgee/react";
import { FolderOpenIcon } from "@phosphor-icons/react";
import type { NewShowProjectData } from "../../newShowTypes";
import { folderOfPath, sanitizeFilename } from "../../newShowCompletion";
import NewShowProblem from "../components/NewShowProblem";
import { isWebBuild } from "@/utilities/webBuild";
import type { FolderProblem } from "@om-electron/database/atomicFile";

const normalizePath = (path: string) => path.replace(/\\/g, "/");

/**
 * Build the file location for a show.
 *
 * The filename tracks the show name only while it is one we generated. Once the
 * user picks their own filename through Browse, that name wins and is never
 * rewritten — a show's file is not required to be named after the show, since a
 * show may eventually span several movements (e.g. "My Show-part1.dots").
 */
const ensureFileLocationHasProjectName = (
    rawLocation: string,
    projectName: string,
    defaultDirectory?: string,
    preserveFilename = false,
) => {
    const sanitizedProjectName = sanitizeFilename(projectName);
    const filename = `${sanitizedProjectName}.dots`;

    let finalFileLocation = rawLocation.trim();
    if (finalFileLocation) {
        const normalizedPath = normalizePath(finalFileLocation);
        const pathParts = normalizedPath.split("/");
        const lastPart = pathParts[pathParts.length - 1];

        if (!lastPart) {
            pathParts[pathParts.length - 1] = filename;
        } else if (!lastPart.endsWith(".dots")) {
            pathParts.push(filename);
        } else if (!preserveFilename && lastPart !== filename) {
            pathParts[pathParts.length - 1] = filename;
        }
        finalFileLocation = pathParts.join("/");
    } else if (defaultDirectory) {
        finalFileLocation = `${normalizePath(defaultDirectory)}/${filename}`;
    }

    return finalFileLocation;
};

interface ProjectStepProps {
    project: NewShowProjectData | null;
    onChange: (project: NewShowProjectData) => void;
    /** Why the show can't be saved in the folder it has now */
    folderProblem: FolderProblem | null;
}

export default function ProjectStep({
    project,
    onChange,
    folderProblem,
}: ProjectStepProps) {
    const { t } = useTranslate();
    const [projectName, setProjectName] = useState(project?.projectName ?? "");
    const [fileLocation, setFileLocation] = useState(
        project?.fileLocation ?? "",
    );
    const [designer, setDesigner] = useState(project?.designer ?? "");
    const [client, setClient] = useState(project?.client ?? "");
    const [defaultDirectory, setDefaultDirectory] = useState("");
    const [fileExists, setFileExists] = useState(false);
    const fileLocationManuallyEdited = useRef(!!project?.fileLocation);
    const initialFilename = project?.fileLocation
        ? normalizePath(project.fileLocation).split("/").pop()
        : undefined;
    /**
     * True once the user picks a filename that isn't the one we generated.
     * Seeded from the incoming project so a custom name survives revisiting
     * this step.
     */
    const filenameCustomized = useRef(
        !!initialFilename &&
            initialFilename.endsWith(".dots") &&
            initialFilename !==
                `${sanitizeFilename(project?.projectName ?? "")}.dots`,
    );
    /** Only the most recent fileExists check may update the warning. */
    const latestFileExistsRequest = useRef(0);
    const checkFileExists = useCallback((path: string) => {
        const requestId = ++latestFileExistsRequest.current;
        void window.electron
            .fileExists(path)
            .then((exists) => {
                if (requestId === latestFileExistsRequest.current)
                    setFileExists(exists);
            })
            .catch(() => {
                if (requestId === latestFileExistsRequest.current)
                    setFileExists(false);
            });
    }, []);

    const syncToParent = useCallback(
        (
            name: string,
            location: string,
            designerVal: string,
            clientVal: string,
        ) => {
            const finalLocation = ensureFileLocationHasProjectName(
                location,
                name,
                defaultDirectory,
                filenameCustomized.current,
            );
            onChange({
                projectName: name.trim(),
                fileLocation: finalLocation,
                designer: designerVal.trim() || undefined,
                client: clientVal.trim() || undefined,
            });
        },
        [defaultDirectory, onChange],
    );

    useEffect(() => {
        const fetchDefaultDirectory = async () => {
            try {
                const storedDefault =
                    await window.electron.getDefaultFilesDirectory();
                if (storedDefault?.trim()) {
                    setDefaultDirectory(normalizePath(storedDefault));
                    return;
                }
                const lastFilePath = await window.electron.databaseGetPath();
                if (lastFilePath?.trim()) {
                    const normalizedPath = normalizePath(lastFilePath);
                    const pathParts = normalizedPath.split("/");
                    pathParts.pop();
                    const directory = pathParts.join("/");
                    if (directory) {
                        setDefaultDirectory(directory);
                        return;
                    }
                }
                const docsPath =
                    await window.electron.getDefaultDocumentsPath();
                setDefaultDirectory(docsPath);
            } catch {
                const docsPath =
                    await window.electron.getDefaultDocumentsPath();
                setDefaultDirectory(docsPath);
            }
        };
        void fetchDefaultDirectory();
    }, []);

    useEffect(() => {
        if (!projectName.trim() || fileLocationManuallyEdited.current) return;
        const autoPath = ensureFileLocationHasProjectName(
            "",
            projectName,
            defaultDirectory,
        );
        if (autoPath) {
            setFileLocation(autoPath);
            checkFileExists(autoPath);
            syncToParent(projectName, autoPath, designer, client);
        }
    }, [
        projectName,
        defaultDirectory,
        designer,
        client,
        syncToParent,
        checkFileExists,
    ]);

    const hasSyncedDefaultDirectory = useRef(false);
    useEffect(() => {
        if (!defaultDirectory || hasSyncedDefaultDirectory.current) return;
        hasSyncedDefaultDirectory.current = true;
        syncToParent(projectName, fileLocation, designer, client);
    }, [
        defaultDirectory,
        projectName,
        fileLocation,
        designer,
        client,
        syncToParent,
    ]);

    const handleBrowse = async () => {
        const result = await window.electron.showSaveDialog({
            buttonLabel: t("launchpage.newShow.browse"),
            defaultPath: fileLocation || defaultDirectory,
            filters: [
                {
                    name: t("launchpage.newShow.steps.project.fileType"),
                    extensions: ["dots"],
                },
            ],
        });
        if (!result.canceled && result.filePath) {
            fileLocationManuallyEdited.current = true;
            // Whatever filename the user picked here wins from now on, unless
            // it is exactly the one we would have generated anyway.
            const chosenFilename = normalizePath(result.filePath)
                .split("/")
                .pop();
            filenameCustomized.current =
                !!chosenFilename &&
                chosenFilename.endsWith(".dots") &&
                chosenFilename !== `${sanitizeFilename(projectName)}.dots`;
            const withName = ensureFileLocationHasProjectName(
                result.filePath,
                projectName,
                undefined,
                filenameCustomized.current,
            );
            setFileLocation(withName);
            checkFileExists(withName);
            syncToParent(projectName, withName, designer, client);
        }
    };

    return (
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-16">
            <WizardFormField label={t("launchpage.newShow.showName")} required>
                <Input
                    value={projectName}
                    onChange={(e) => {
                        const name = e.target.value;
                        setProjectName(name);
                        // Keep the displayed path in step with the one sent to
                        // the wizard. syncToParent already renames the file to
                        // match, including after Browse has set the directory,
                        // so without this the preview shows a stale filename.
                        const nextLocation = ensureFileLocationHasProjectName(
                            fileLocation,
                            name,
                            defaultDirectory,
                            filenameCustomized.current,
                        );
                        if (nextLocation !== fileLocation) {
                            setFileLocation(nextLocation);
                            checkFileExists(nextLocation);
                        }
                        syncToParent(name, fileLocation, designer, client);
                    }}
                    placeholder={t("launchpage.newShow.showName")}
                    autoFocus
                />
                {/* A web show lives in the browser until downloaded: no location. */}
                {!isWebBuild && (
                    <div className="flex items-center gap-8">
                        <div className="text-text-subtitle bg-fg-2 rounded-6 border-stroke text-body min-h-30 grow border px-8 py-4">
                            {fileLocation ?? ""}
                        </div>
                        <Button
                            type="button"
                            variant="secondary"
                            size="compact"
                            onClick={() => void handleBrowse()}
                        >
                            <FolderOpenIcon size={20} />
                            <T keyName="launchpage.newShow.browse" />
                        </Button>
                    </div>
                )}
            </WizardFormField>
            {folderProblem && (
                <NewShowProblem>
                    {t(`launchpage.newShow.folderProblem.${folderProblem}`, {
                        folder: folderOfPath(project?.fileLocation ?? ""),
                    })}
                </NewShowProblem>
            )}
            {fileExists && !folderProblem && !isWebBuild && (
                <WarningNote>
                    <T keyName="launchpage.newShow.fileExistsWarning" />
                </WarningNote>
            )}
            <WizardFormField label={t("launchpage.newShow.designer")}>
                <Input
                    value={designer}
                    onChange={(e) => {
                        const value = e.target.value;
                        setDesigner(value);
                        syncToParent(projectName, fileLocation, value, client);
                    }}
                />
            </WizardFormField>
            <WizardFormField label={t("launchpage.newShow.client")}>
                <Input
                    value={client}
                    onChange={(e) => {
                        const value = e.target.value;
                        setClient(value);
                        syncToParent(
                            projectName,
                            fileLocation,
                            designer,
                            value,
                        );
                    }}
                />
            </WizardFormField>
        </div>
    );
}
