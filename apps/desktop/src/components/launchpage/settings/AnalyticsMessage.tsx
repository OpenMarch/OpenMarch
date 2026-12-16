import { CheckCircleIcon, XCircleIcon } from "@phosphor-icons/react";
import { T } from "@tolgee/react";
import { siteUrl } from "@/global/siteUrl";

interface AnalyticsMessageProps {
    hasOptedOut: boolean;
}

export default function AnalyticsMessage({
    hasOptedOut,
}: AnalyticsMessageProps) {
    if (!hasOptedOut) {
        return (
            <div className="bg-green/20 text-green-foreground rounded-6 text-body flex items-center gap-8 p-12">
                <CheckCircleIcon size={32} className="text-green shrink-0" />
                <div className="flex flex-col gap-8">
                    <p>
                        <T keyName="settings.privacy.analytics.enabled.use" />
                    </p>
                    <p>
                        <T keyName="settings.privacy.analytics.enabled.thanks" />
                    </p>
                </div>
            </div>
        );
    }

    return (
        <div className="bg-red/20 text-red-foreground rounded-6 text-body flex items-center gap-8 p-12">
            <XCircleIcon size={64} className="text-red-500" />
            <p>
                <T
                    keyName="settings.privacy.analytics.disabled"
                    params={{
                        a: (content) => (
                            <a
                                href={siteUrl("/about/submitting-feedback")}
                                target="_blank"
                                rel="noreferrer"
                                className="text-accent underline"
                            >
                                {content}
                            </a>
                        ),
                    }}
                />
            </p>
        </div>
    );
}
