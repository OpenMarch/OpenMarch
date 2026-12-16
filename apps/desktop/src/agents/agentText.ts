import tolgee from "@/global/singletons/Tolgee";

/**
 * Text written for an agent's model, always in English (council plan 2026-12-11): tool
 * descriptions and parameter refusals the agent boundary makes. A model reads English best, and
 * agents then read the same whatever language the person uses OpenMarch in. Text the person reads
 * in the app stays in their language.
 */
export function agentText(
    key: string,
    params?: Record<string, string | number>,
): string {
    // `noWrap`: never the in-context editor's markers, even with Tolgee's tools on
    return tolgee.t({ key, params, language: "en", noWrap: true } as never);
}
