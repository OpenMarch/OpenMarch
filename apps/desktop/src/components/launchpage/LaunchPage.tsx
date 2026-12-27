import { Button, ListItem } from "@openmarch/ui";
import TitleBar from "../titlebar/TitleBar";
import RecoverableShows from "./RecoverableShows";
import {
    BugIcon,
    DiscordLogoIcon,
    FolderIcon,
    GearSixIcon,
    GithubLogoIcon,
    GraduationCapIcon,
    InstagramLogoIcon,
    NewspaperIcon,
    PatreonLogoIcon,
    PlusIcon,
    TShirtIcon,
} from "@phosphor-icons/react";
import * as Tabs from "@radix-ui/react-tabs";
import {
    useCallback,
    useEffect,
    useRef,
    useState,
    type MouseEvent,
    type ReactNode,
} from "react";
import { T, useTranslate } from "@tolgee/react";
import { runAction } from "@/shortcuts/registry";
import FilesContent from "./files/FilesContent";
import WebShowLibrary from "../web/WebShowLibrary";
import { isWebBuild } from "@/utilities/webBuild";
import { canSendReports } from "@/feedback/openReport";
import LearnContent from "./learn/LearnContent";
import WhatsNewContent from "./whatsNew/WhatsNewContent";
import { WhatsNewCard, WhatsNewPanel } from "./whatsNew/WhatsNewPanel";
import { panelItems } from "@/startFeed/startFeed";
import {
    useStartFeed,
    useUnseenNews,
    useWhatsNewPanel,
} from "@/startFeed/useStartFeed";
import { useWindowSize } from "@/hooks/useWindowSize";
import MacOS12Notice from "./MacOS12Notice";
import { Tip } from "../ui/Tip";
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

/** Narrower than this, the files would have no room beside the What's New panel */
const PANEL_MIN_WINDOW_WIDTH = 960;

export default function LaunchPage({ setDatabaseIsReady }: LaunchPageProps) {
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
                    <StartPageTabs setDatabaseIsReady={setDatabaseIsReady} />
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

/** The start page itself: the sidebar, the tab it shows and the What's New panel. */
function StartPageTabs({ setDatabaseIsReady }: LaunchPageProps) {
    const [selectedTab, setSelectedTab] = useState("files");
    const feed = useStartFeed();
    const { unseen, markSeen } = useUnseenNews(feed);
    const panel = useWhatsNewPanel();
    const { width } = useWindowSize();
    const news = panelItems(feed);
    const hasRoom = width >= PANEL_MIN_WINDOW_WIDTH;
    const onFiles = selectedTab === "files" && news.length > 0;
    const panelShown = onFiles && hasRoom && panel.open;

    // Closing the panel takes its button away, and opening it the card's: the keyboard moves
    // to the one that undoes it. Not after a mouse click, where focus would open its tooltip.
    const closeRef = useRef<HTMLButtonElement>(null);
    const expandRef = useRef<HTMLButtonElement>(null);
    const moveFocus = useRef(false);
    const setPanelOpen = (open: boolean, event: MouseEvent) => {
        moveFocus.current = event.detail === 0;
        panel.setOpen(open);
    };
    useEffect(() => {
        if (!moveFocus.current) return;
        moveFocus.current = false;
        (panelShown ? closeRef : expandRef).current?.focus();
    }, [panelShown]);

    // Also when a newer feed arrives while the tab is open
    useEffect(() => {
        if (selectedTab === "whatsNew") markSeen();
    }, [selectedTab, markSeen]);

    return (
        <Tabs.Root
            value={selectedTab}
            onValueChange={setSelectedTab}
            orientation="vertical"
            className="text-text z-10 flex h-full min-h-0 w-full min-w-0 gap-8 p-8"
        >
            <Sidebar
                setDatabaseIsReady={setDatabaseIsReady}
                onCreateNew={() => void requestOpenNewShowDialog()}
                selectedTab={selectedTab}
                hasNews={unseen && selectedTab !== "whatsNew"}
            >
                {onFiles && !panelShown && (
                    <WhatsNewCard
                        item={news[0]}
                        onExpand={
                            hasRoom
                                ? (event) => setPanelOpen(true, event)
                                : undefined
                        }
                        expandRef={expandRef}
                    />
                )}
            </Sidebar>
            {/* The web editor lists the shows kept in this browser */}
            {isWebBuild ? <WebShowLibrary /> : <FilesContent />}
            <LearnContent feed={feed} />
            <WhatsNewContent feed={feed} />
            {panelShown && (
                <WhatsNewPanel
                    items={news}
                    onClose={(event) => setPanelOpen(false, event)}
                    onSeeAll={() => setSelectedTab("whatsNew")}
                    closeRef={closeRef}
                />
            )}
        </Tabs.Root>
    );
}

const LINKS = [
    // i18n-ignore: service names, the same in every language
    {
        service: "Discord",
        url: "https://discord.gg/eTsQ98uZzq",
        Icon: DiscordLogoIcon,
    },
    {
        service: "Instagram",
        url: "https://www.instagram.com/openmarchapp/",
        Icon: InstagramLogoIcon,
    },
    {
        service: "GitHub",
        url: "https://github.com/OpenMarch/OpenMarch",
        Icon: GithubLogoIcon,
    },
    {
        service: "Patreon",
        url: "https://www.patreon.com/openmarch",
        Icon: PatreonLogoIcon,
    },
];

const ICON_LINK_CLASS =
    "rounded-6 border-stroke text-text bg-fg-2 hover:border-accent touch:h-44 flex h-36 min-w-0 flex-1 items-center justify-center border transition-colors duration-150";

function Sidebar({
    setDatabaseIsReady,
    onCreateNew,
    selectedTab,
    hasNews,
    children,
}: LaunchPageProps & {
    onCreateNew: () => void;
    selectedTab: string;
    /** Marks the What's New tab */
    hasNews: boolean;
    /** Above the links at the bottom */
    children?: ReactNode;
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
        <Tabs.List className="bg-fg-1 border-stroke rounded-6 flex h-full w-[260px] shrink-0 flex-col justify-between gap-12 overflow-y-auto border p-12">
            <section className="flex flex-col gap-12">
                <div className="flex min-w-0 flex-col gap-8">
                    <Button className="w-full px-12 py-8" onClick={onCreateNew}>
                        <PlusIcon size={24} className="shrink-0" />
                        <span className="min-w-0 break-words">
                            <T keyName="launchpage.files.createNew" />
                        </span>
                    </Button>
                    <Button
                        onClick={() => void handleOpenExisting()}
                        className="w-full px-12 py-8"
                        variant="secondary"
                    >
                        <FolderIcon size={24} className="shrink-0" />
                        <span className="min-w-0 break-words">
                            <T keyName="launchpage.files.openFile" />
                        </span>
                    </Button>
                </div>
                <div className="flex min-w-0 flex-col">
                    <Tabs.Trigger value="files">
                        <ListItem selected={selectedTab === "files"}>
                            <FolderIcon size={24} className="shrink-0" />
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
                            <GraduationCapIcon size={24} className="shrink-0" />
                            <span className="min-w-0 break-words">
                                <T keyName="launchpage.learn.title" />
                            </span>
                        </ListItem>
                    </Tabs.Trigger>
                    <Tabs.Trigger value="whatsNew">
                        <ListItem selected={selectedTab === "whatsNew"}>
                            <NewspaperIcon size={24} className="shrink-0" />
                            <span className="min-w-0 break-words">
                                <T keyName="launchpage.whatsNew.title" />
                            </span>
                            {hasNews && (
                                <span
                                    role="img"
                                    aria-label={t("launchpage.whatsNew.unseen")}
                                    className="bg-accent ml-auto size-8 shrink-0 rounded-full"
                                />
                            )}
                        </ListItem>
                    </Tabs.Trigger>
                </div>
            </section>
            <section className="flex flex-col gap-8">
                <MacOS12Notice />
                {children}
                <div className="flex gap-6">
                    {LINKS.map(({ service, url, Icon }) => (
                        <a
                            key={service}
                            href={url}
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t("launchpage.social.link", {
                                service,
                            })}
                            className={ICON_LINK_CLASS}
                        >
                            <Icon size={24} />
                        </a>
                    ))}
                    <Tip label={t("launchpage.merch")} side="top">
                        <a
                            href="https://store.openmarch.com"
                            target="_blank"
                            rel="noreferrer"
                            aria-label={t("launchpage.merch")}
                            className={ICON_LINK_CLASS}
                        >
                            <TShirtIcon size={24} />
                        </a>
                    </Tip>
                </div>
                <div className="flex min-w-0 flex-col">
                    {canSendReports && (
                        <button
                            type="button"
                            onClick={() => runAction("reportFeedback")}
                        >
                            <ListItem>
                                <BugIcon size={24} className="shrink-0" />
                                <span className="min-w-0 text-left break-words">
                                    <T keyName="actions.ui.reportFeedback" />
                                </span>
                            </ListItem>
                        </button>
                    )}
                    <button
                        type="button"
                        onClick={() => void runAction("openSettings")}
                    >
                        <ListItem>
                            <GearSixIcon size={24} className="shrink-0" />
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
