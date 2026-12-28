import { Button } from "@openmarch/ui";
import {
    CheckIcon,
    TrashSimpleIcon,
    ArrowUUpLeftIcon,
} from "@phosphor-icons/react";
import { RgbaColor, rgbaToHex, rgbaToHsva, Sketch } from "@uiw/react-color";
import * as Popover from "@radix-ui/react-popover";
import FormField, { StaticFormField } from "./FormField";
import { T, useTranslate } from "@tolgee/react";
import { useColorEdit } from "./useColorEdit";

interface ColorPickerProps {
    initialColor: RgbaColor;
    label: string;
    tooltip?: string;
    defaultColor?: RgbaColor;
    onChange?: (color: RgbaColor) => void;
    onBlur?: (color: RgbaColor) => void;
    className?: string;
    doNotUseForm?: boolean;
}

function getContrastingColor(color: RgbaColor): string {
    return color.r * 0.299 + color.g * 0.587 + color.b * 0.114 > 186
        ? "#000000"
        : "#ffffff";
}

/**
 *
 * @param initialColor - The initial color of the color picker
 * @param label - The label of the color picker
 * @param tooltip - The tooltip of the color picker
 * @param defaultColor - The default color of the color picker
 * @param onChange - The function to call when the color changes
 * @param className - The class name of the color picker
 * @param size - Compact or default
 * @param doNotUseForm - Whether to use the form field or not (if true, the color picker will not be inside a form field)
 * @returns
 */
export default function ColorPicker({
    initialColor,
    label,
    tooltip,
    defaultColor,
    onChange,
    onBlur,
    className,
    doNotUseForm = false,
}: ColorPickerProps) {
    const edit = useColorEdit(initialColor, (color) => {
        onChange?.(color);
        onBlur?.(color);
    });
    const internalComponent = (
        <DefaultColorPicker edit={edit} defaultColor={defaultColor} />
    );

    if (doNotUseForm)
        return (
            <StaticFormField
                label={label}
                tooltip={tooltip}
                className={className}
            >
                {internalComponent}
            </StaticFormField>
        );
    else
        return (
            <FormField label={label} tooltip={tooltip} className={className}>
                <div>{internalComponent}</div>
            </FormField>
        );
}

function DefaultColorPicker({
    edit,
    defaultColor,
}: {
    edit: ReturnType<typeof useColorEdit<RgbaColor>>;
    defaultColor?: RgbaColor;
}) {
    const { t } = useTranslate();
    return (
        <div className="flex items-center gap-8">
            <Popover.Root {...edit.popover}>
                <Popover.Trigger
                    className="flex-between font border-stroke text-body rounded-6 col-span-5 flex h-fit w-fit cursor-pointer items-center justify-center border px-12 py-6 font-mono leading-none"
                    style={{
                        backgroundColor: rgbaToHex(edit.color),
                        color: getContrastingColor(edit.color),
                    }}
                    tabIndex={0}
                >
                    {rgbaToHex(edit.color).toUpperCase()}
                    {/* i18n-ignore: color code notation (hex, then -a and the alpha value), not prose */}
                    {"-a"}
                    {edit.color.a === 1
                        ? 1
                        : edit.color.a === 0
                          ? 0
                          : edit.color.a.toPrecision(2)}
                </Popover.Trigger>
                <Popover.Portal>
                    <Popover.Content
                        align="start"
                        side="bottom"
                        sideOffset={8}
                        collisionPadding={20}
                        avoidCollisions={true}
                        {...edit.content}
                        className="rounded-6 shadow-modal animate-fade-in z-50 bg-white p-2"
                    >
                        <div className="z-50 my-8 flex items-center justify-between px-12">
                            <Popover.Close
                                className="text-sub flex w-fit items-center gap-4 text-black duration-150 ease-out hover:text-red-800"
                                onClick={edit.discard}
                            >
                                <T keyName="colorPicker.discard" />
                                <TrashSimpleIcon size={22} />
                            </Popover.Close>
                            <Popover.Close className="text-sub flex w-fit items-center gap-4 text-black duration-150 ease-out hover:text-green-800">
                                <T keyName="colorPicker.save" />
                                <CheckIcon size={22} />
                            </Popover.Close>
                        </div>
                        <Sketch
                            color={rgbaToHsva(edit.color)}
                            onChange={edit.change}
                            onKeyDown={edit.onKeyDown}
                            className="bg-fg-2"
                        />
                    </Popover.Content>
                </Popover.Portal>
            </Popover.Root>

            {defaultColor && (
                <Button
                    aria-label={t("colorPicker.resetToDefault")}
                    tooltipSide="right"
                    size="compact"
                    tooltipText={t("colorPicker.resetToDefault")}
                    variant="secondary"
                    ref={edit.resetButton}
                    onClick={() => edit.reset(defaultColor)}
                    className="rounded-6 h-full"
                    content="icon"
                >
                    <ArrowUUpLeftIcon size={20} />
                </Button>
            )}
        </div>
    );
}
