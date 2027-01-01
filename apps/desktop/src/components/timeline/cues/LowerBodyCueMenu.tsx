/**
 * What a Lower body cue's menu adds to a cue's (the menu itself is `EquipmentLane.tsx`): Change
 * to › another shape, then what its own shape can be: the dance position, how deep a plié goes, the
 * way a lunge or a kneel goes (the eight ways, or degrees typed), which foot, and a rond de
 * jambe's way and height. A setting that changes nothing in the shape isn't listed.
 *
 * Each runs the cue commands (`useCueCommands`), which act on the picked cue: the menu's. While
 * the show plays each says why it can't be changed (`reason`), as the menu's others do.
 */
import type { ReactNode } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CaretRightIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import {
    KEEP_MENU_EVENTS,
    MenuItemWithReason,
    SUBMENU_TRIGGER_EVENTS,
    TIMELINE_MENU_CONTENT_CLASS,
} from "@/components/timeline/TimelineRangeMenu";
import { MENU_ITEM_CLASS } from "@/components/ui/popupClasses";
import type { DatabaseCue } from "@/db-functions/cues";
import { latestCueCommands } from "@/cues/latestCueCommands";
import {
    DIRECTIONS,
    LOWER_BODY_VALUES,
    directionOfShape,
    directionsFor,
    lowerBodyValueName,
    shapeChoices,
} from "@/cues/lowerBody";
import { directionOf } from "@/view3d/core/marchers/postures";
import { CueNumberField } from "./CueNumberField";

/** A submenu of a cue's menu. */
function SubMenu({
    testId,
    label,
    children,
}: {
    testId: string;
    label: string;
    children: ReactNode;
}) {
    return (
        <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger
                data-testid={testId}
                {...SUBMENU_TRIGGER_EVENTS}
                className={MENU_ITEM_CLASS}
            >
                {label}
                <CaretRightIcon size={12} className="ml-auto" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                    data-testid={`${testId}-content`}
                    sideOffset={4}
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    {children}
                </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
        </DropdownMenu.Sub>
    );
}

export function LowerBodyCueMenu({
    cue,
    reason,
}: {
    cue: DatabaseCue;
    /** Why the cue can't be changed now, or null */
    reason: string | null;
}) {
    const { t } = useTranslate();
    const name = lowerBodyValueName(cue.value);
    if (name === null) return null;
    const set = (settings: Record<string, unknown>) =>
        latestCueCommands()?.changeLowerBody({ settings });
    const item = (
        testId: string,
        label: string,
        checked: boolean,
        run: () => void,
    ) => (
        <MenuItemWithReason
            key={testId}
            testId={`cue-menu-${testId}`}
            reason={reason}
            reasonTestId={`cue-menu-${testId}-reason`}
            checked={checked}
            onSelect={() => !checked && run()}
        >
            {label}
        </MenuItemWithReason>
    );
    /** A setting picked from a list; nothing where the shape doesn't have it */
    const choices = (
        key: Parameters<typeof shapeChoices>[1],
        label: string,
        nameOf: (option: string) => string,
    ) => {
        const found = shapeChoices(cue, key);
        return (
            found && (
                <SubMenu testId={`cue-menu-${key}`} label={label}>
                    {found.options.map((option) =>
                        item(
                            `${key}-${option}`,
                            nameOf(option),
                            option === found.now,
                            () => set({ [key]: option }),
                        ),
                    )}
                </SubMenu>
            )
        );
    };
    const direction = directionOfShape(cue);
    return (
        <>
            <SubMenu
                testId="cue-menu-change-to"
                label={t("cues.lane.changeTo")}
            >
                {LOWER_BODY_VALUES.map((value) => {
                    const own = lowerBodyValueName(value)!;
                    return item(
                        `lower-body-${own}`,
                        t(`cues.lowerBodyValue.${own}`),
                        value === cue.value,
                        () => latestCueCommands()?.changeLowerBody({ value }),
                    );
                })}
            </SubMenu>
            {choices("position", t("cues.lowerBodyValue.position"), (n) =>
                n === "standing"
                    ? t("cues.lane.asTheyStand")
                    : t(`cues.lowerBodyMenu.position${n}`),
            )}
            {choices("depth", t("cues.lane.depth"), (depth) =>
                t(`cues.lowerBodyMenu.${depth}Plie`),
            )}
            {direction !== null && (
                <>
                    <SubMenu
                        testId="cue-menu-direction"
                        label={t("cues.lane.direction")}
                    >
                        {directionsFor(cue.value).map((way) =>
                            item(
                                `direction-${way}`,
                                t(`cues.lowerBodyMenu.lunge${way}`),
                                DIRECTIONS[way] === direction,
                                () => set({ direction: DIRECTIONS[way] }),
                            ),
                        )}
                    </SubMenu>
                    <CueNumberField
                        key={cue.id}
                        testId="cue-menu-degrees"
                        label={t("cues.lane.degrees")}
                        hint={t("cues.lane.degreesHint")}
                        value={direction}
                        step={5}
                        parse={(text) => directionOf(text, 0)}
                        write={(degrees) => set({ direction: degrees })}
                        reason={reason}
                    />
                </>
            )}
            {choices("way", t("cues.lane.rondWay"), (way) =>
                t(
                    way === "inward"
                        ? "cues.lowerBodyMenu.rondIn"
                        : "cues.lowerBodyMenu.rondOut",
                ),
            )}
            {choices("height", t("cues.lane.rondHeight"), (height) =>
                t(`cues.lane.rondHeights.${height}`),
            )}
            {choices(
                "foot",
                t(
                    name === "rondDeJambe"
                        ? "cues.lane.workingLeg"
                        : name === "lunge" || name === "barLunge"
                          ? "cues.lane.footOnto"
                          : "cues.lane.footFront",
                ),
                (foot) => t(`cues.lane.foot.${foot}`),
            )}
        </>
    );
}
