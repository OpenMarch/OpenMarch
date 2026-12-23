import Measure from "@/global/classes/Measure";
import Page from "@/global/classes/Page";
import tolgee from "@/global/singletons/Tolgee";
import { recolorMarcherIconSvg } from "@/assets/open-march-marcher";
import { getVideoThemeColors, type VideoTheme } from "./videoTheme";

/**
 * Optional info overlay drawn on each exported video frame so viewers can
 * tell where they are in the show (set, counts, measure, rehearsal mark,
 * tempo, clock).
 */
export interface OverlayOptions {
    /** Show the current set transition, e.g. "Set 4 → 5" */
    showSet: boolean;
    /** Show the count within the current transition, e.g. "Count 7 / 16" */
    showCounts: boolean;
    /** Show the measure number and active rehearsal mark, e.g. "m. 23" + "A" */
    showMeasures: boolean;
    /** Show the current tempo, e.g. "144 bpm" */
    showTempo: boolean;
    /** Show elapsed / total time, e.g. "1:23 / 6:45" */
    showClock: boolean;
    /** The overlay's translated text, built from whole strings */
    text: OverlayText;
}

/**
 * Builds each overlay line from its values. The values are already formatted
 * (padded numbers, set names), or digit templates when the overlay measures
 * its widest possible text, so a formatter must only place them in the string.
 */
export interface OverlayText {
    /** e.g. "Set 4" */
    set: (set: string) => string;
    /** e.g. "Set 4 → 5" */
    setTransition: (from: string, to: string) => string;
    /** e.g. "Count 7 / 16" */
    count: (count: string, total: string) => string;
    /** e.g. "m. 23" */
    measure: (measure: string) => string;
    /** e.g. "[A]  m. 23" */
    measureWithMark: (measure: string, mark: string) => string;
    /** e.g. "144 bpm" */
    tempo: (bpm: string) => string;
}

/**
 * Where and how large the overlay is drawn, normalized to the frame size so
 * the same placement works for any export resolution.
 */
export interface OverlayPlacement {
    /** Left edge of the box as a fraction of the frame width (0-1) */
    x: number;
    /** Top edge of the box as a fraction of the frame height (0-1) */
    y: number;
    /** Multiplier on the base font size */
    scale: number;
    /**
     * Maximum box width as a fraction of the frame width. Controls how
     * items wrap: wide enough fits everything on one row, narrower stacks
     * items onto multiple rows.
     */
    widthFraction: number;
}

export const DEFAULT_OVERLAY_PLACEMENT: OverlayPlacement = {
    x: 0.02,
    y: 0.93,
    scale: 1,
    widthFraction: 0.75,
};

/** Pixel rectangle of the drawn overlay box, for preview hit-testing */
export interface OverlayRect {
    x: number;
    y: number;
    width: number;
    height: number;
}

/** Show-wide digit widths so numeric overlay fields keep a stable layout. */
export interface OverlayFormatBounds {
    countDigits: number;
    measureDigits: number;
    clockMinuteDigits: number;
    tempoDigits: number;
    /** Max digit length of page number portions (e.g. "12" in "12A") */
    setNumberDigits: number;
    /** Max letter suffix length on page names (0–2; subsets use one letter almost always) */
    setSuffixChars: number;
}

export interface OverlayState {
    /** Name of the set the marchers are leaving (null on the first page) */
    previousSetName: string | null;
    /** Name of the set the marchers are moving toward */
    setName: string;
    /** 1-based count within the current transition; 0 in counts before set 1 that are in no page */
    count: number;
    /** Total counts of the current transition */
    totalCounts: number;
    measureNumber: number | null;
    /** Most recent rehearsal mark at or before the current measure */
    rehearsalMark: string | null;
    tempoBpm: number | null;
    timeSeconds: number;
    totalSeconds: number;
    formatBounds: OverlayFormatBounds;
}

/**
 * Precomputed, monotonically-advancing lookup over the show's timing
 * objects. The export loop queries strictly increasing timestamps, so each
 * cursor only ever moves forward, making per-frame lookups O(1).
 */
export class OverlayTimeline {
    private readonly pages: Page[];
    private readonly measures: Measure[];
    private readonly totalSeconds: number;
    private readonly formatBounds: OverlayFormatBounds;
    private pageCursor = 0;
    private measureCursor = 0;

    constructor(sortedPages: Page[], measures: Measure[]) {
        this.pages = sortedPages;
        this.measures = measures;
        const lastPage = sortedPages[sortedPages.length - 1];
        this.totalSeconds = lastPage
            ? lastPage.timestamp + lastPage.duration
            : 0;
        this.formatBounds = computeFormatBounds(
            sortedPages,
            measures,
            this.totalSeconds,
        );
    }

    /**
     * @param timeSeconds - Show time; must not decrease between calls
     */
    getState(timeSeconds: number): OverlayState {
        // Advance to the page whose transition covers this time. The first
        // page has duration 0, so it is skipped immediately.
        while (
            this.pageCursor < this.pages.length - 1 &&
            timeSeconds >=
                this.pages[this.pageCursor].timestamp +
                    this.pages[this.pageCursor].duration
        ) {
            this.pageCursor++;
        }
        const page = this.pages[this.pageCursor];

        // 1-based count within the page: the last beat that has started. None has during counts
        // before set 1 that are in no page, as the 3D view's readout says too (#1018)
        let count = timeSeconds < page.timestamp ? 0 : 1;
        for (let i = page.beats.length - 1; i >= 0; i--) {
            if (page.beats[i].timestamp <= timeSeconds) {
                count = i + 1;
                break;
            }
        }

        while (
            this.measureCursor < this.measures.length - 1 &&
            timeSeconds >= this.measures[this.measureCursor + 1].timestamp
        ) {
            this.measureCursor++;
        }
        const measure = this.measures[this.measureCursor] as
            | Measure
            | undefined;
        // The active rehearsal mark is the most recent one at or before the
        // current measure (marks denote the start of a section)
        let rehearsalMark: string | null = null;
        if (measure && measure.timestamp <= timeSeconds) {
            for (let i = this.measureCursor; i >= 0; i--) {
                if (this.measures[i].rehearsalMark) {
                    rehearsalMark = this.measures[i].rehearsalMark;
                    break;
                }
            }
        }

        // Tempo from the beat currently sounding; before set 1's first beat, that beat's
        const currentBeat = page.beats[Math.max(count - 1, 0)];
        const tempoBpm = currentBeat?.duration
            ? Math.round(60 / currentBeat.duration)
            : null;

        return {
            previousSetName:
                this.pageCursor > 0
                    ? this.pages[this.pageCursor - 1].name
                    : null,
            setName: page.name,
            count,
            totalCounts: Math.max(page.counts, page.beats.length),
            measureNumber:
                measure && measure.timestamp <= timeSeconds
                    ? measure.number
                    : null,
            rehearsalMark,
            tempoBpm,
            timeSeconds,
            totalSeconds: this.totalSeconds,
            formatBounds: this.formatBounds,
        };
    }
}

export function computeFormatBounds(
    pages: Page[],
    measures: Measure[],
    totalSeconds: number,
): OverlayFormatBounds {
    const countDigits = Math.max(
        1,
        ...pages.map(
            (page) => String(Math.max(page.counts, page.beats.length)).length,
        ),
    );
    const measureDigits =
        measures.length > 0
            ? Math.max(
                  1,
                  ...measures.map((measure) => String(measure.number).length),
              )
            : 1;
    const clockMinuteDigits = Math.max(
        1,
        String(Math.floor(totalSeconds / 60)).length,
    );
    let setNumberDigits = 1;
    let setSuffixChars = 0;
    for (const page of pages) {
        const parsed = parsePageName(page.name);
        setNumberDigits = Math.max(setNumberDigits, parsed.numberDigits);
        setSuffixChars = Math.max(setSuffixChars, parsed.suffixChars);
    }
    return {
        countDigits,
        measureDigits,
        clockMinuteDigits,
        tempoDigits: 3,
        setNumberDigits,
        setSuffixChars: Math.min(setSuffixChars, 2),
    };
}

const PAGE_NAME_PATTERN = /^(\d+)([A-Za-z]*)$/;

function parsePageName(name: string): {
    numberDigits: number;
    suffixChars: number;
} {
    const match = name.match(PAGE_NAME_PATTERN);
    if (!match) {
        return { numberDigits: name.length, suffixChars: 0 };
    }
    return {
        numberDigits: match[1].length,
        suffixChars: match[2].length,
    };
}

function setNameLayoutTemplate(
    setNumberDigits: number,
    setSuffixChars: number,
): string {
    return digitTemplate(setNumberDigits) + "M".repeat(setSuffixChars);
}

export function padInteger(value: number, width: number): string {
    return String(value).padStart(width, "0");
}

export function padIntegerSpaced(value: number, width: number): string {
    return String(value).padStart(width, " ");
}

export function digitTemplate(width: number): string {
    return "8".repeat(width);
}

export function formatClock(seconds: number, minuteWidth?: number): string {
    const total = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(total / 60);
    const mins =
        minuteWidth !== undefined
            ? padIntegerSpaced(minutes, minuteWidth)
            : String(minutes);
    return `${mins}:${(total % 60).toString().padStart(2, "0")}`;
}

function formatClockLayout(minuteWidth: number): string {
    const mins = padIntegerSpaced(
        Number(digitTemplate(minuteWidth)),
        minuteWidth,
    );
    return `${mins}:88`;
}

/** Fixed-width elapsed/total pair with the slash anchored between both fields. */
export function formatClockRange(
    timeSeconds: number,
    totalSeconds: number,
    minuteWidth: number,
): { text: string; layoutText: string } {
    const fieldWidth = formatClockLayout(minuteWidth).length;
    const elapsed = formatClock(timeSeconds, minuteWidth).padStart(
        fieldWidth,
        " ",
    );
    const total = formatClock(totalSeconds, minuteWidth);
    const layoutElapsed = formatClockLayout(minuteWidth).padStart(
        fieldWidth,
        " ",
    );
    const layoutTotal = formatClockLayout(minuteWidth);
    return {
        text: `${elapsed} / ${total}`,
        layoutText: `${layoutElapsed} / ${layoutTotal}`,
    };
}

const FONT_FAMILY =
    "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif";
const SEPARATOR = "  ·  ";

export interface OverlaySegment {
    text: string;
    bold: boolean;
    /** When set, used only for layout width in drawOverlay */
    layoutText?: string;
}

/**
 * Build the list of overlay items to display. Each segment flows like an
 * inline element: segments share a row when they fit within the placement
 * width and wrap onto new rows when they don't.
 */
export function buildOverlaySegments(
    state: OverlayState,
    options: OverlayOptions,
): OverlaySegment[] {
    const {
        countDigits,
        measureDigits,
        clockMinuteDigits,
        tempoDigits,
        setNumberDigits,
        setSuffixChars,
    } = state.formatBounds;
    const countTemplate = digitTemplate(countDigits);
    const setTemplate = setNameLayoutTemplate(setNumberDigits, setSuffixChars);
    const { text } = options;
    const setTransitionLayout = text.setTransition(setTemplate, setTemplate);
    const segments: OverlaySegment[] = [];
    if (options.showSet) {
        segments.push({
            text: state.previousSetName
                ? text.setTransition(state.previousSetName, state.setName)
                : text.set(state.setName),
            layoutText: setTransitionLayout,
            bold: true,
        });
    }
    if (options.showCounts) {
        segments.push({
            text: text.count(
                padInteger(state.count, countDigits),
                padInteger(state.totalCounts, countDigits),
            ),
            layoutText: text.count(countTemplate, countTemplate),
            bold: true,
        });
    }
    if (options.showMeasures && state.measureNumber !== null) {
        const measureNumber = padInteger(state.measureNumber, measureDigits);
        const measureTemplate = digitTemplate(measureDigits);
        segments.push({
            text: state.rehearsalMark
                ? text.measureWithMark(measureNumber, state.rehearsalMark)
                : text.measure(measureNumber),
            layoutText: state.rehearsalMark
                ? text.measureWithMark(measureTemplate, state.rehearsalMark)
                : text.measure(measureTemplate),
            bold: false,
        });
    }
    if (options.showTempo && state.tempoBpm !== null) {
        segments.push({
            text: text.tempo(padIntegerSpaced(state.tempoBpm, tempoDigits)),
            layoutText: text.tempo(digitTemplate(tempoDigits)),
            bold: false,
        });
    }
    if (options.showClock) {
        const clock = formatClockRange(
            state.timeSeconds,
            state.totalSeconds,
            clockMinuteDigits,
        );
        segments.push({
            text: clock.text,
            layoutText: clock.layoutText,
            bold: false,
        });
    }
    return segments;
}

const clamp = (value: number, min: number, max: number) =>
    Math.min(Math.max(value, min), max);

/**
 * Draw the overlay HUD on a video frame. Position, size, and width all come
 * from the normalized placement, so 720p and 4K renders look identical and
 * the in-modal preview matches the final video.
 *
 * @returns The pixel rect of the drawn box (used by the preview for
 * drag/resize hit-testing), or null if nothing was drawn.
 */
// eslint-disable-next-line max-lines-per-function
export function drawOverlay(
    ctx: CanvasRenderingContext2D,
    state: OverlayState,
    options: OverlayOptions,
    placement: OverlayPlacement,
    frameWidth: number,
    frameHeight: number,
    theme: VideoTheme,
): OverlayRect | null {
    const segments = buildOverlaySegments(state, options);
    if (segments.length === 0) return null;
    const colors = getVideoThemeColors(theme);

    const fontSize = Math.max(
        9,
        Math.round(frameHeight * 0.028 * placement.scale),
    );
    const padding = Math.round(fontSize * 0.6);
    const lineHeight = Math.round(fontSize * 1.35);
    const font = (bold: boolean) =>
        `${bold ? 600 : 400} ${fontSize}px ${FONT_FAMILY}`;

    ctx.save();
    const widths = segments.map((segment) => {
        ctx.font = font(segment.bold);
        return ctx.measureText(segment.layoutText ?? segment.text).width;
    });
    ctx.font = font(false);
    const separatorWidth = ctx.measureText(SEPARATOR).width;

    // Greedy row wrapping; a single segment is never broken, so the box can
    // always fit the widest item even below the requested width
    const maxContentWidth = Math.max(
        frameWidth * placement.widthFraction - padding * 2,
        ...widths,
    );
    const rows: number[][] = [[]];
    let rowWidth = 0;
    segments.forEach((_, i) => {
        const row = rows[rows.length - 1];
        const addedWidth =
            row.length > 0 ? separatorWidth + widths[i] : widths[i];
        if (row.length > 0 && rowWidth + addedWidth > maxContentWidth) {
            rows.push([i]);
            rowWidth = widths[i];
        } else {
            row.push(i);
            rowWidth += addedWidth;
        }
    });

    const rowWidths = rows.map((row) =>
        row.reduce(
            (total, i, j) => total + widths[i] + (j > 0 ? separatorWidth : 0),
            0,
        ),
    );
    const boxWidth = Math.max(...rowWidths) + padding * 2;
    const boxHeight = rows.length * lineHeight + padding * 2;
    const boxX = clamp(
        placement.x * frameWidth,
        0,
        Math.max(0, frameWidth - boxWidth),
    );
    const boxY = clamp(
        placement.y * frameHeight,
        0,
        Math.max(0, frameHeight - boxHeight),
    );

    ctx.fillStyle = colors.overlayBg;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxWidth, boxHeight, Math.round(padding * 0.66));
    ctx.fill();

    ctx.textBaseline = "middle";
    rows.forEach((row, rowIndex) => {
        let textX = boxX + padding;
        const textY = boxY + padding + rowIndex * lineHeight + lineHeight / 2;
        row.forEach((i, j) => {
            if (j > 0) {
                ctx.font = font(false);
                ctx.fillStyle = colors.overlayTextMuted;
                ctx.fillText(SEPARATOR, textX, textY);
                textX += separatorWidth;
            }
            ctx.font = font(segments[i].bold);
            ctx.fillStyle = colors.overlayText;
            ctx.fillText(segments[i].text, textX, textY);
            textX += widths[i];
        });
    });

    ctx.restore();
    return { x: boxX, y: boxY, width: boxWidth, height: boxHeight };
}

/* ------------------------------ Branding ------------------------------ */

/** The branding line, in the app's language. Resolved per frame so it's never frozen at load. */
function brandingText(): string {
    return tolgee.t("exportCoordinates.videoBranding", {
        product: "OpenMarch", // i18n-ignore: product name, the same in every language
    });
}

const logoPromises = new Map<VideoTheme, Promise<HTMLImageElement | null>>();

/** Load the OpenMarch marcher icon for canvas drawing. Cached per theme. */
export function loadBrandingLogo(
    theme: VideoTheme,
): Promise<HTMLImageElement | null> {
    const cached = logoPromises.get(theme);
    if (cached) return cached;

    const promise = new Promise<HTMLImageElement | null>((resolve) => {
        const svg = recolorMarcherIconSvg(
            getVideoThemeColors(theme).brandingLogoHex,
        );
        const url = URL.createObjectURL(
            new Blob([svg], { type: "image/svg+xml" }),
        );
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => resolve(null);
        image.src = url;
    });
    logoPromises.set(theme, promise);
    return promise;
}

/**
 * Draw the "Made with OpenMarch" watermark in the bottom-right corner of a
 * video frame.
 */
export function drawBranding(
    ctx: CanvasRenderingContext2D,
    logo: HTMLImageElement | null,
    frameWidth: number,
    frameHeight: number,
    theme: VideoTheme,
): void {
    const colors = getVideoThemeColors(theme);
    const fontSize = Math.max(8, Math.round(frameHeight * 0.019));
    const margin = Math.round(frameHeight * 0.02);
    const padding = Math.round(fontSize * 1);
    const verticalPadding = Math.round(padding / 2);

    ctx.save();
    ctx.font = `500 ${fontSize}px ${FONT_FAMILY}`;
    ctx.textBaseline = "middle";
    const text = brandingText();
    const textWidth = ctx.measureText(text).width;
    const logoHeight = Math.round(fontSize * 1.4);
    const logoWidth = logo
        ? Math.round(logoHeight * (logo.width / logo.height))
        : 0;
    const gap = logo ? Math.round(fontSize * 0.5) : 0;

    const boxWidth = padding * 2 + logoWidth + gap + textWidth;
    const boxHeight = Math.max(logoHeight, fontSize) + verticalPadding * 2;
    const boxX = frameWidth - margin - boxWidth;
    const boxY = frameHeight - margin - boxHeight;

    ctx.fillStyle = colors.brandingBg;
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxWidth, boxHeight, Math.round(boxHeight / 2));
    ctx.fill();

    const centerY = boxY + boxHeight / 2;
    if (logo) {
        ctx.globalAlpha = 0.92;
        ctx.drawImage(
            logo,
            boxX + padding,
            centerY - logoHeight / 2,
            logoWidth,
            logoHeight,
        );
        ctx.globalAlpha = 1;
    }
    ctx.fillStyle = colors.brandingText;
    ctx.fillText(text, boxX + padding + logoWidth + gap, centerY);
    ctx.restore();
}
