import { Button, ListItem } from "@openmarch/ui";
import TitleBar from "../titlebar/TitleBar";
import RecoverableShows from "./RecoverableShows";
import clsx from "clsx";
import {
    BugIcon,
    DiscordLogoIcon,
    FolderIcon,
    GearSixIcon,
    GithubLogoIcon,
    LightbulbIcon,
    PatreonLogoIcon,
    PlusIcon,
    TShirtIcon,
} from "@phosphor-icons/react";
import * as Tabs from "@radix-ui/react-tabs";
import { useCallback, useEffect, useRef, useState } from "react";
import { T, useTranslate } from "@tolgee/react";
import { runAction } from "@/shortcuts/registry";
import FilesContent from "./files/FilesContent";
import WebShowLibrary from "../web/WebShowLibrary";
import { isWebBuild } from "@/utilities/webBuild";
import { canSendReports } from "@/feedback/openReport";
import LearnContent from "./learn/LearnContent";
import MacOS12Notice from "./MacOS12Notice";
import Toaster from "../ui/Toaster";
import NewShowDialog from "./NewShowDialog";
import { useQueryClient } from "@tanstack/react-query";
import { databaseReadyQueryOptions } from "@/hooks/useDatabaseReady";
import WelcomeFlow from "../welcome/WelcomeFlow";
import { shouldShowWelcomeFlow } from "../welcome/welcomeFlowSteps";
import { useAnalyticsQuestionStore } from "@/stores/AnalyticsQuestionStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import {
    clearNewShowDialogSessionFlag,
    NEW_SHOW_DIALOG_SESSION_KEY,
    OPEN_NEW_SHOW_DIALOG_EVENT,
    requestOpenNewShowDialog,
    shouldOpenNewShowDialogFromSession,
} from "@/utilities/openNewShowDialog";

interface LaunchPageProps {
    setDatabaseIsReady: (isReady: boolean) => void;
}

export default function LaunchPage({ setDatabaseIsReady }: LaunchPageProps) {
    const [selectedTab, setSelectedTab] = useState("files");
    const [newShowOpen, setNewShowOpen] = useState(false);
    const queryClient = useQueryClient();

    // First launch (UI-19): the welcome flow is the page until it's finished.
    // While the mode is loading or the flow is showing, a request for the
    // new-show wizard waits for it.
    const editorModeLoaded = useEditorModeStore((state) => state.loaded);
    const editorMode = useEditorModeStore((state) => state.mode);
    const analytics = useAnalyticsQuestionStore((state) => state.status);
    const welcomeOpen = shouldShowWelcomeFlow({
        loaded: editorModeLoaded,
        mode: editorMode,
        analytics,
    });
    const welcomeBlocks = !editorModeLoaded || editorMode === null;
    const welcomeBlocksRef = useRef(welcomeBlocks);
    welcomeBlocksRef.current = welcomeBlocks;
    const [newShowDeferred, setNewShowDeferred] = useState(false);

    const openNewShowDialog = useCallback(() => {
        if (welcomeBlocksRef.current) setNewShowDeferred(true);
        else setNewShowOpen(true);
    }, []);

    useEffect(() => {
        if (!welcomeBlocks && newShowDeferred) {
            setNewShowDeferred(false);
            setNewShowOpen(true);
        }
    }, [welcomeBlocks, newShowDeferred]);

    const handleWelcomeFinish = useCallback(
        ({ willReload }: { willReload: boolean }) => {
            // The window reloads after an analytics answer; carry the request over.
            if (willReload && newShowDeferred)
                sessionStorage.setItem(NEW_SHOW_DIALOG_SESSION_KEY, "1");
        },
        [newShowDeferred],
    );

    useEffect(() => {
        const tryOpenFromPending = async () => {
            const pendingFromStore =
                (await window.electron.getPendingNewShowDialog()) === true;
            const pendingFromSession = shouldOpenNewShowDialogFromSession();

            if (pendingFromStore || pendingFromSession) {
                if (pendingFromStore) {
                    await window.electron.clearPendingNewShowDialog();
                }
                clearNewShowDialogSessionFlag();
                openNewShowDialog();
            }
        };

        void tryOpenFromPending();

        const handleOpenEvent = () => openNewShowDialog();
        window.addEventListener(OPEN_NEW_SHOW_DIALOG_EVENT, handleOpenEvent);

        const unsubscribe = window.electron.onNewShowOpen(() => {
            openNewShowDialog();
        });

        return () => {
            window.removeEventListener(
                OPEN_NEW_SHOW_DIALOG_EVENT,
                handleOpenEvent,
            );
            unsubscribe?.();
        };
    }, [openNewShowDialog]);

    const handleCreated = useCallback(() => {
        void queryClient.invalidateQueries({
            queryKey: databaseReadyQueryOptions().queryKey,
        });
        setDatabaseIsReady(true);
    }, [queryClient, setDatabaseIsReady]);

    return (
        <div className="from-bg-1 to-accent flex h-full min-h-0 w-full flex-col bg-linear-to-br from-[60%] to-[150%]">
            <TitleBar />
            {/* Unpublished changes a crash left in working copies (ADR 0018) */}
            {!isWebBuild && !welcomeOpen && (
                <RecoverableShows onRecovered={handleCreated} />
            )}
            {/* First launch: the welcome flow is the whole page until it's
                finished. Nothing shows while the stored mode is being read. */}
            {welcomeOpen ? (
                <WelcomeFlow onFinish={handleWelcomeFinish} />
            ) : (
                editorModeLoaded && (
                    <Tabs.Root
                        value={selectedTab}
                        onValueChange={setSelectedTab}
                        className={clsx(
                            "text-text z-10 flex h-full min-h-0 w-full min-w-0 gap-8 p-8",
                        )}
                    >
                        <Sidebar
                            setDatabaseIsReady={setDatabaseIsReady}
                            onCreateNew={() => void requestOpenNewShowDialog()}
                            selectedTab={selectedTab}
                        />
                        {/* The web editor lists the shows kept in this browser */}
                        {isWebBuild ? <WebShowLibrary /> : <FilesContent />}
                        <LearnContent />
                    </Tabs.Root>
                )
            )}
            <NewShowDialog
                open={newShowOpen}
                onOpenChange={setNewShowOpen}
                onCreated={handleCreated}
            />
            <Toaster />
        </div>
    );
}

function Sidebar({
    setDatabaseIsReady,
    onCreateNew,
    selectedTab,
}: LaunchPageProps & {
    onCreateNew: () => void;
    selectedTab: string;
}) {
    const { t } = useTranslate();
    async function handleOpenExisting() {
        console.log("Opening existing file...");
        try {
            const dataBaseIsReady = await window.electron.databaseLoad();
            console.log("Database load result:", dataBaseIsReady);

            if (dataBaseIsReady === 200) {
                setDatabaseIsReady(true);
            }
        } catch (error) {
            console.error("Error opening existing file:", error);
        }
    }
    return (
        <Tabs.List className="bg-fg-1 border-stroke rounded-6 flex h-full w-[350px] flex-col justify-between border p-12">
            <section className="flex flex-col gap-12">
                <p className="text-body text-text/60">
                    <T keyName="launchpage.title" />
                </p>
                <div className="flex min-w-0 gap-8">
                    <Button
                        className="h-fit w-full min-w-0 flex-shrink px-8 leading-tight"
                        onClick={onCreateNew}
                    >
                        <PlusIcon size={24} className="flex-shrink-0" />
                        <span className="h-fit min-w-0 leading-tight break-words">
                            <T keyName="launchpage.files.createNew" />
                        </span>
                    </Button>
                    <Button
                        onClick={() => void handleOpenExisting()}
                        className="h-fit w-full min-w-0 flex-shrink px-8 leading-tight"
                        variant="secondary"
                    >
                        <FolderIcon size={24} className="flex-shrink-0" />
                        <span className="h-fit min-w-0 leading-tight break-words">
                            <T keyName="launchpage.files.openFile" />
                        </span>
                    </Button>
                </div>
                <div className="flex min-w-0 flex-col">
                    <Tabs.Trigger value="files">
                        <ListItem selected={selectedTab === "files"}>
                            <FolderIcon size={24} className="flex-shrink-0" />
                            <span className="min-w-0 break-words">
                                {isWebBuild ? (
                                    <T keyName="web.library.tab" />
                                ) : (
                                    <T keyName="launchpage.files.title" />
                                )}
                            </span>
                        </ListItem>
                    </Tabs.Trigger>
                    <Tabs.Trigger value="learn">
                        <ListItem selected={selectedTab === "learn"}>
                            <LightbulbIcon
                                size={24}
                                className="flex-shrink-0"
                            />
                            <span className="min-w-0 break-words">
                                <T keyName="launchpage.learn.title" />
                            </span>
                        </ListItem>
                    </Tabs.Trigger>
                </div>
            </section>
            <section className="flex flex-col gap-8">
                <div className="flex flex-col">
                    <MacOS12Notice />
                    {canSendReports && (
                        <button
                            type="button"
                            onClick={() => runAction("reportFeedback")}
                            className={`rounded-6 border-stroke text-text bg-fg-2 hover:border-accent relative mb-8 flex min-h-[2.5rem] w-full min-w-0 items-center justify-start gap-8 overflow-hidden border px-12 duration-150 ease-out`}
                        >
                            <BugIcon size={24} className="flex-shrink-0" />
                            <span className="min-w-0 break-words">
                                <T keyName="actions.ui.reportFeedback" />
                            </span>
                        </button>
                    )}
                    <div className="flex gap-8">
                        <a
                            href="https://discord.gg/eTsQ98uZzq"
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t("launchpage.social.link", {
                                // i18n-ignore: service name, the same in every language
                                service: "Discord",
                            })}
                            className={`rounded-6 border-stroke text-text bg-fg-2 hover:border-accent relative mb-8 flex h-[2.5rem] w-full items-center justify-center gap-8 overflow-clip border px-12 duration-150 ease-out`}
                        >
                            <DiscordLogoIcon size={24} />
                        </a>
                        <a
                            href="https://github.com/OpenMarch/OpenMarch"
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t("launchpage.social.link", {
                                // i18n-ignore: service name, the same in every language
                                service: "GitHub",
                            })}
                            className={`rounded-6 border-stroke text-text bg-fg-2 hover:border-accent relative mb-8 flex h-[2.5rem] w-full items-center justify-center gap-8 overflow-clip border px-12 duration-150 ease-out`}
                        >
                            <GithubLogoIcon size={24} />
                        </a>
                        <a
                            href="https://www.patreon.com/openmarch"
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t("launchpage.social.link", {
                                // i18n-ignore: service name, the same in every language
                                service: "Patreon",
                            })}
                            className={`rounded-6 border-stroke text-text bg-fg-2 hover:border-accent relative mb-8 flex h-[2.5rem] w-full items-center justify-center gap-8 overflow-clip border px-12 duration-150 ease-out`}
                        >
                            <PatreonLogoIcon size={24} />
                        </a>
                    </div>
                    <a
                        href="https://store.openmarch.com"
                        target="_blank"
                        rel="noreferrer"
                        className={`rounded-6 border-stroke text-text bg-fg-2 hover:border-accent relative mb-8 flex min-h-[2.5rem] w-full min-w-0 items-center justify-start gap-8 overflow-hidden border px-12 duration-150 ease-out`}
                    >
                        <TShirtIcon size={24} className="flex-shrink-0" />
                        <span className="min-w-0 break-words">
                            <T keyName="launchpage.merch" />
                        </span>
                        {/* A decorative glow behind the button, sized by its classes */}
                        <div
                            aria-hidden="true"
                            className="bg-accent absolute right-[5%] bottom-[-15%] -z-10 h-[1rem] w-[6rem] rounded-full opacity-75 blur-xl"
                        />
                    </a>
                </div>
                <hr className="border-stroke w-full border" />
                <div className="flex min-w-0 flex-col">
                    <button
                        type="button"
                        onClick={() => void runAction("openSettings")}
                    >
                        <ListItem>
                            <GearSixIcon size={24} className="flex-shrink-0" />
                            <span className="min-w-0 break-words">
                                <T keyName="launchpage.settings.title" />
                            </span>
                        </ListItem>
                    </button>
                </div>
            </section>
        </Tabs.List>
    );
}
