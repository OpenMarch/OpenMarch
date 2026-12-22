import { useState } from "react";
import {
    Button,
    Dialog,
    DialogContent,
    DialogTitle,
    DialogDescription,
    DialogClose,
    getButtonClassName,
} from "@openmarch/ui";
import { LogoWindows, LogoMacOS, LogoLinux } from "@/components/Logos";
import { HeartIcon } from "@phosphor-icons/react";

/** The latest release, or on the preview site the matching pre-release. */
const LATEST_RELEASE_DOWNLOAD_URL = import.meta.env.PUBLIC_DOWNLOAD_URL;

export default function DownloadCards() {
    const [donationDialogOpen, setDonationDialogOpen] = useState(false);

    const handleDownloadClick = () => {
        // Show donation dialog after a short delay to let download start
        setTimeout(() => {
            setDonationDialogOpen(true);
        }, 500);
    };

    return (
        <>
            <div className="grid h-fit w-full min-w-0 grid-cols-3 gap-8 max-[1024px]:grid-cols-2 max-[768px]:grid-cols-1">
                {/* Windows Card */}
                <div className="rounded-6 border-stroke bg-fg-1 flex flex-col items-center justify-center gap-24 border p-48 max-[600px]:p-24">
                    <LogoWindows />
                    <h1 className="text-h1 max-[520px]:text-h2">Windows</h1>
                    <div className="flex flex-wrap gap-12">
                        <a
                            href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-windows.exe`}
                            onClick={handleDownloadClick}
                            download
                        >
                            <Button variant="secondary">Download .exe</Button>
                        </a>
                    </div>
                </div>

                {/* macOS Card */}
                <div className="rounded-6 border-stroke bg-fg-1 flex flex-col items-center justify-center gap-24 border p-48 max-[600px]:p-24">
                    <LogoMacOS />
                    <h1 className="text-h1 max-[520px]:text-h2">macOS</h1>
                    <div className="flex flex-col items-center justify-center gap-12">
                        <a
                            href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-macos-arm64.dmg`}
                            onClick={handleDownloadClick}
                            download
                        >
                            <Button variant="secondary">
                                Download for Apple Silicon
                            </Button>
                        </a>
                        <a
                            href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-macos-x64.dmg`}
                            onClick={handleDownloadClick}
                            download
                        >
                            <Button variant="secondary">
                                Download for Intel
                            </Button>
                        </a>
                    </div>
                </div>

                {/* Linux Card */}
                <div className="rounded-6 border-stroke bg-fg-1 flex flex-col items-center justify-center gap-24 border p-48 max-[600px]:p-24">
                    <LogoLinux />
                    <h1 className="text-h1 max-[520px]:text-h2">Linux</h1>
                    <div className="flex w-full flex-col items-center gap-16">
                        <div className="flex flex-wrap items-center justify-center gap-8">
                            <h2 className="text-body text-text-subtitle">
                                AppImage
                            </h2>
                            <div className="flex flex-wrap justify-center gap-8">
                                <a
                                    href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-linux-x86_64.AppImage`}
                                    onClick={handleDownloadClick}
                                    download
                                    aria-label="Download AppImage for x64"
                                    className={getButtonClassName({
                                        variant: "secondary",
                                        size: "compact",
                                    })}
                                >
                                    x64
                                </a>
                                <a
                                    href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-linux-arm64.AppImage`}
                                    onClick={handleDownloadClick}
                                    download
                                    aria-label="Download AppImage for ARM"
                                    className={getButtonClassName({
                                        variant: "secondary",
                                        size: "compact",
                                    })}
                                >
                                    ARM
                                </a>
                            </div>
                        </div>
                        {import.meta.env.PUBLIC_HAS_DEB && (
                            <div className="flex flex-wrap items-center justify-center gap-8">
                                <h2 className="text-body text-text-subtitle">
                                    Debian package
                                </h2>
                                <div className="flex flex-wrap justify-center gap-8">
                                    <a
                                        href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-linux-amd64.deb`}
                                        onClick={handleDownloadClick}
                                        download
                                        aria-label="Download Debian package for x64"
                                        className={getButtonClassName({
                                            variant: "secondary",
                                            size: "compact",
                                        })}
                                    >
                                        x64
                                    </a>
                                    <a
                                        href={`${LATEST_RELEASE_DOWNLOAD_URL}/OpenMarch-linux-arm64.deb`}
                                        onClick={handleDownloadClick}
                                        download
                                        aria-label="Download Debian package for ARM"
                                        className={getButtonClassName({
                                            variant: "secondary",
                                            size: "compact",
                                        })}
                                    >
                                        ARM
                                    </a>
                                </div>
                            </div>
                        )}
                        <div className="flex flex-wrap items-center justify-center gap-8">
                            <h2 className="text-body text-text-subtitle">
                                Snap
                            </h2>
                            <a href="https://snapcraft.io/openmarch">
                                <Button variant="secondary" size="compact">
                                    Snapcraft
                                </Button>
                            </a>
                        </div>
                    </div>
                </div>
            </div>

            {/* Donation Dialog */}
            <Dialog
                open={donationDialogOpen}
                onOpenChange={setDonationDialogOpen}
            >
                <DialogContent className="max-w-md">
                    <DialogTitle>
                        <div className="flex items-center gap-8">
                            <HeartIcon size={24} className="text-red" />
                            Support OpenMarch
                        </div>
                    </DialogTitle>
                    <DialogDescription>
                        <div className="flex flex-col gap-16">
                            <p>
                                Thanks for downloading OpenMarch! Your download
                                should start shortly.
                            </p>
                            <div className="bg-fg-2 rounded-6 border-stroke border p-16">
                                <p className="text-text text-sm">
                                    OpenMarch is a free, open-source project
                                    built by passionate developers. If you find
                                    it useful, consider supporting our work to
                                    help us continue improving the app and
                                    adding new features.
                                </p>
                            </div>
                            <div className="flex gap-6">
                                <a
                                    href="https://pay.openmarch.com/b/eVq28jcq13RXgAlbOPfbq00"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="w-full"
                                >
                                    <Button
                                        variant="primary"
                                        className="flex w-full items-center gap-8"
                                    >
                                        <HeartIcon size={16} />
                                        Leave a Donation
                                    </Button>
                                </a>
                                <DialogClose>
                                    <Button
                                        variant="secondary"
                                        className="whitespace-nowrap"
                                    >
                                        Maybe later
                                    </Button>
                                </DialogClose>
                            </div>
                        </div>
                    </DialogDescription>
                </DialogContent>
            </Dialog>
        </>
    );
}
