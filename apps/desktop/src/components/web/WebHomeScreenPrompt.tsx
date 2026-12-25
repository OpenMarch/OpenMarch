import { Button, Dialog, DialogContent, DialogTitle } from "@openmarch/ui";
import { Description as DialogDescription } from "@radix-ui/react-dialog";
import { ExportIcon } from "@phosphor-icons/react";
import { useTolgee } from "@tolgee/react";
import { useWebLibraryStore } from "@/stores/WebLibraryStore";
import { appleTouchDeviceName } from "@/utilities/device";
import { useWelcomeFlowStore } from "@/stores/WelcomeFlowStore";

/**
 * Once, in Safari on an iPad or iPhone: how to add OpenMarch to the Home
 * Screen, so the device keeps the shows (see utilities/homeScreen.ts). Shown in place of
 * the welcome on that visit.
 */
export default function WebHomeScreenPrompt() {
    const { t } = useTolgee(["language"]);
    const open = useWebLibraryStore((state) => state.homeScreenPromptOpen);
    const set = useWebLibraryStore((state) => state.set);
    // Waits while the welcome flow is on screen, as the web welcome does
    const welcomeFlowShowing = useWelcomeFlowStore((s) => s.showing);
    const close = () => set({ homeScreenPromptOpen: false });
    // Only offered on these devices, so the name is always known in practice
    const device = appleTouchDeviceName() ?? "iPad";
    return (
        <Dialog
            open={open && !welcomeFlowShowing}
            onOpenChange={(next) => !next && close()}
        >
            <DialogContent className="w-[32rem]">
                <DialogTitle>
                    {t("web.homeScreen.titleDevice", { device })}
                </DialogTitle>
                <DialogDescription className="text-body text-text">
                    {t("web.homeScreen.why")}
                </DialogDescription>
                <section className="flex flex-col gap-6">
                    <h3 className="text-body text-text font-medium">
                        {t("web.homeScreen.whyTitle")}
                    </h3>
                    <ul className="text-body text-text-subtitle flex list-disc flex-col gap-4 pl-24">
                        <li>{t("web.homeScreen.why1Device", { device })}</li>
                        <li>{t("web.homeScreen.why2")}</li>
                        <li>{t("web.homeScreen.why3")}</li>
                    </ul>
                </section>
                <section className="flex flex-col gap-6">
                    <h3 className="text-body text-text font-medium">
                        {t("web.homeScreen.howTitle")}
                    </h3>
                    <ol className="text-body flex list-decimal flex-col gap-8 pl-24">
                        <li>
                            {t("web.homeScreen.step1")}{" "}
                            <ExportIcon
                                size={18}
                                aria-hidden
                                className="text-accent inline align-text-bottom"
                            />
                        </li>
                        <li>{t("web.homeScreen.step2")}</li>
                        <li>{t("web.homeScreen.step3")}</li>
                    </ol>
                </section>
                <p className="text-sub text-text-subtitle">
                    {t("web.homeScreen.note")}
                </p>
                <div className="flex justify-end">
                    <Button onClick={close}>{t("web.gotIt")}</Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
