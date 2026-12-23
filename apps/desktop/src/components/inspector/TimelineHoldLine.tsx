import { useMemo, type ReactNode } from "react";
import { useTranslate } from "@tolgee/react";
import { ArrowRightIcon } from "@phosphor-icons/react";
import { useSelectedPage } from "@/context/SelectedPageContext";
import { useTimingObjects } from "@/hooks";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    marcherStateOnPage,
    marksByMarcher,
    readMarcherState,
    sharedPageState,
    type NamedFlag,
    type SharedPageState,
    type SincePage,
} from "@/timeline/marcherState";
import { holdTerms } from "@/timeline/holdTerms";
import { useHeldMarksStore } from "@/timeline/useHeldMarks";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    resolverSpans,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { OWN_KEYS_WITH_SPACE } from "@/components/timeline/timelineHotkeys";
import { TransportTooltipProvider } from "@/components/timeline/ShortcutTooltip";
import { Tip } from "@/components/ui/Tip";
import { useExpertHolds } from "@/timeline/useExpertHolds";

/**
 * The selection's state on the current page, in timeline mode (docs/timeline/ui.md UI-18;
 * `marcherState.ts`, ADR 0012 §8.3): Defined, Moving, Held or Not defined, where the selected
 * marchers agree; nothing when they don't, and nothing on the first page. The current page is the
 * selected page, which follows the paused playhead (`useTimelinePageBridge`).
 */
export function useSelectionPageState(
    marcherIds: readonly number[],
): SharedPageState | null {
    const resolver = useTimelineResolverStore((s) => s.resolver);
    const spansVersion = useTimelineResolverStore((s) => s.spansVersion);
    const { pages } = useTimingObjects()!;
    const { selectedPage } = useSelectedPage()!;
    const marks = useHeldMarksStore((s) => s.marks);
    return useMemo(() => {
        void spansVersion; // a new version means new spans
        if (!resolver || !selectedPage || marcherIds.length === 0) return null;
        const all = pageFlags(pages);
        const current = all.findIndex((f) => f.page.id === selectedPage.id);
        // The first page is everyone's starting spot: no line
        if (current <= 0) return null;
        const flags: NamedFlag[] = all.map((f) => ({
            beat: f.flag,
            name: f.page.name,
        }));
        const held = marksByMarcher(marks);
        return sharedPageState(
            marcherIds.map((id) =>
                marcherStateOnPage(
                    readMarcherState(
                        resolverSpans(resolver, id),
                        held.get(id) ?? [],
                    ),
                    flags[current]!.beat,
                    flags,
                ),
            ),
        );
    }, [resolver, spansVersion, pages, selectedPage, marcherIds, marks]);
}

const LINK_CLASS =
    "text-body text-text decoration-text/40 hover:decoration-text focus-visible:ring-accent rounded-6 inline-flex items-center gap-4 leading-none underline underline-offset-4 focus-visible:ring focus-visible:outline-none";

/**
 * The marcher inspector's line for the selected marchers (UI-18), under Step Size: their state on
 * the current page (`marcherState.ts`), in the working words (`holdTerms`). A Defined marcher
 * "Moves on this page". The others are a link (defined-coordinates 08: readable, and visibly a
 * link) to the page the state points at: "Moving · lands on Page 5" for the page its move lands
 * on, "Held · since Page 3" for the page its hold starts on, "Not defined · showing Page 2" for
 * the page it last landed on. A mix of Held and Not defined keeps "Last moved on Page 2". Nothing
 * where they don't agree.
 *
 * How many of the selection are Held is `TimelineHeldCount`'s line, higher up.
 */
export default function TimelineHoldLine({
    marcherIds,
}: {
    marcherIds: readonly number[];
}) {
    const { t } = useTranslate();
    const state = useSelectionPageState(marcherIds);
    let line: ReactNode = null;
    const plain = (text: string) => (
        <p
            className="text-body text-text px-6 leading-none"
            data-testid="timeline-hold-line"
        >
            {text}
        </p>
    );
    if (state?.kind === "defined")
        line = plain(
            t("inspector.marcher.timeline.movesOnThisPage", {
                defaultValue: "Moves on this page",
            }),
        );
    else if (state?.kind === "moving" && !state.landing)
        // A move that lands after the last page: nowhere to jump to
        line = plain(holdTerms().moving);
    else if (state) {
        const target = state.kind === "moving" ? state.landing! : state.page;
        line = (
            <p className="flex flex-wrap items-center gap-6 px-6 leading-none">
                {/* A long press shows it on a tablet, where nothing hovers (tablet plan 4.2) */}
                <Tip side="bottom" label={linkTip(t, state)}>
                    <button
                        type="button"
                        className={LINK_CLASS}
                        data-timeline-own-keys={OWN_KEYS_WITH_SPACE}
                        data-testid="timeline-hold-line"
                        // The go-to-page navigation: the playhead to the page's flag
                        onClick={() =>
                            useTimelineSelectionStore
                                .getState()
                                .seek(target.beat)
                        }
                    >
                        {linkText(t, state)}
                        <ArrowRightIcon size={14} aria-hidden />
                    </button>
                </Tip>
            </p>
        );
    }
    if (!line) return null;
    return (
        <TransportTooltipProvider disableHoverableContent>
            {line}
        </TransportTooltipProvider>
    );
}

/**
 * Where only some of the selection is Held at the playhead (fork #476; holds review R1), how many:
 * "1 of 2 selected Held". A mixed drag edits each marcher by its own kind. It sits by the selected
 * marchers' numbers, at the top of the inspector, so it shows without scrolling (#805); the field's
 * editing label says it too.
 */
export function TimelineHeldCount({
    marcherIds,
}: {
    marcherIds: readonly number[];
}) {
    const { t } = useTranslate();
    const { partlyHeld } = useExpertHolds(marcherIds);
    if (!partlyHeld) return null;
    return (
        <p
            className="text-body text-text px-6 leading-none"
            data-testid="timeline-held-count"
        >
            {t("inspector.marcher.timeline.heldOfSelected", {
                defaultValue: "{count} of {total} selected {held}",
                ...holdTerms(),
                count: partlyHeld.held,
                total: partlyHeld.total,
            })}
        </p>
    );
}

type Translate = ReturnType<typeof useTranslate>["t"];

/** A state the line shows as a link to a page. */
type LinkedState = Exclude<SharedPageState, { kind: "defined" }>;

/** Where the link goes, and why: its tooltip. */
function linkTip(t: Translate, state: LinkedState): string {
    if (state.kind === "moving")
        return t("inspector.marcher.timeline.goToLandingPage", {
            defaultValue: "Go to Page {page}, where this move lands",
            page: state.landing?.name,
        });
    if (state.fromStart)
        return t("inspector.marcher.timeline.goToStart", {
            defaultValue: "Go to the start",
        });
    return state.kind === "held"
        ? t("inspector.marcher.timeline.goToHeldPage", {
              defaultValue: "Go to Page {page}, where this hold starts",
              page: state.page.name,
          })
        : t("inspector.marcher.timeline.goToPage", {
              defaultValue:
                  "Go to Page {page}, where these marchers last moved",
              page: state.page.name,
          });
}

/** The link's words: the state, and the page it points at. */
function linkText(t: Translate, state: LinkedState): string {
    if (state.kind === "moving")
        return t("inspector.marcher.timeline.movingLandsOn", {
            defaultValue: "{moving} · lands on Page {page}",
            ...holdTerms(),
            page: state.landing?.name,
        });
    const { page, fromStart }: SincePage = state;
    if (state.kind === "notDefined")
        return fromStart
            ? t("inspector.marcher.timeline.notDefinedFromStart", {
                  defaultValue: "{notDefined} · showing the start",
                  ...holdTerms(),
              })
            : t("inspector.marcher.timeline.notDefinedShowing", {
                  defaultValue: "{notDefined} · showing Page {page}",
                  ...holdTerms(),
                  page: page.name,
              });
    if (state.kind === "held")
        return fromStart
            ? t("inspector.marcher.timeline.heldFromStart", {
                  defaultValue: "{held} · since the start",
                  ...holdTerms(),
              })
            : t("inspector.marcher.timeline.heldSince", {
                  defaultValue: "{held} · since Page {page}",
                  ...holdTerms(),
                  page: page.name,
              });
    return fromStart
        ? t("inspector.marcher.timeline.holdFromStart", {
              defaultValue: "No moves since the start",
          })
        : t("inspector.marcher.timeline.holdFrom", {
              defaultValue: "Last moved on Page {page}",
              page: page.name,
          });
}
