import { T } from "@tolgee/react";
import AgentsSettings from "@/components/launchpage/settings/AgentsSettings";

/**
 * Settings > Experimental: features still being built, which may change or go away. Each is one
 * group under its own heading. Desktop only (hidden in the web build, where it would be empty).
 */
export default function ExperimentalSettings() {
    return (
        <div className="flex flex-col gap-24">
            {/* AI agents (ADR 0022): every control as it was in its own section */}
            <section
                className="flex flex-col gap-16"
                aria-labelledby="experimental-agents"
                data-testid="experimental-agents"
            >
                <h2 id="experimental-agents" className="text-h5">
                    <T keyName="settings.experimental.agents" />
                </h2>
                <AgentsSettings />
            </section>
        </div>
    );
}
