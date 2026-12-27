import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import * as Form from "@radix-ui/react-form";
import {
    Select,
    SelectContent,
    SelectGroup,
    SelectItem,
    SelectLabel,
    SelectSeparator,
    SelectTriggerButton,
} from "@openmarch/ui";
import { cameraLaneAvailable } from "@/cameraLane/available";
import { cameraCutsQueryOptions } from "@/hooks/queries/useCameraCuts";
import type { VenueCameraNames } from "@/cameraLane/useVenueCameraNames";
import type { Picture3d } from "./exportVideo3d";

/** What the video shows: the 2D field, or the 3D View filmed (fork #1522). */
export type VideoPicture = { readonly kind: "field" } | Picture3d;

export const FIELD_PICTURE: VideoPicture = { kind: "field" };

/** `picture`, or the 2D field once its camera isn't one of the venue's. `cameras` null: loading. */
export function availablePicture(
    picture: VideoPicture,
    cameras: readonly { readonly id: string }[] | null,
): VideoPicture {
    const gone =
        picture.kind === "camera" &&
        cameras !== null &&
        !cameras.some((camera) => camera.id === picture.cameraId);
    return gone ? FIELD_PICTURE : picture;
}

const valueOf = (picture: VideoPicture) =>
    picture.kind === "camera" ? `camera:${picture.cameraId}` : picture.kind;

function pictureOf(value: string): VideoPicture {
    if (value.startsWith("camera:"))
        return { kind: "camera", cameraId: value.slice("camera:".length) };
    return value === "director" ? { kind: "director" } : FIELD_PICTURE;
}

/**
 * The Export video dialog's Picture choice: the 2D field, as before, or the 3D View filmed by the
 * Director cameras lane or by one of the venue's cameras throughout. The lane is offered only where
 * Director Mode is (`cameraLaneAvailable`); the venue's cameras always are.
 */
export default function PictureChoice({
    value,
    cameras,
    onChange,
    className,
}: {
    value: VideoPicture;
    /** The venue's, or null while they load */
    cameras: VenueCameraNames["cameras"];
    onChange: (picture: VideoPicture) => void;
    className?: string;
}) {
    const { t } = useTranslate();
    const laneAvailable = cameraLaneAvailable();
    const { data: cuts } = useQuery({
        ...cameraCutsQueryOptions(),
        enabled: laneAvailable,
    });
    const hasCuts = (cuts?.length ?? 0) > 0;
    const label =
        value.kind === "field"
            ? t("exportCoordinates.videoPictureField")
            : value.kind === "director"
              ? t("cameraLane.name")
              : (cameras?.find((c) => c.id === value.cameraId)?.name ?? "");

    return (
        <Form.Field
            name="picture"
            className={`flex w-full items-center justify-between gap-12 ${className ?? ""}`}
        >
            <Form.Label className="text-body">
                {t("exportCoordinates.videoPicture")}
            </Form.Label>
            <Select
                value={valueOf(value)}
                onValueChange={(next) => onChange(pictureOf(next))}
            >
                <SelectTriggerButton
                    label={label}
                    className="w-[14rem] whitespace-nowrap"
                    data-testid="video-picture"
                />
                <SelectContent>
                    <SelectItem value="field">
                        {t("exportCoordinates.videoPictureField")}
                    </SelectItem>
                    {laneAvailable && (
                        <SelectItem value="director" disabled={!hasCuts}>
                            {hasCuts
                                ? t("cameraLane.name")
                                : t("exportCoordinates.videoPictureNoCuts")}
                        </SelectItem>
                    )}
                    {cameras && cameras.length > 0 && (
                        <>
                            <SelectSeparator />
                            <SelectGroup>
                                <SelectLabel>
                                    {t("exportCoordinates.videoPictureCamera")}
                                </SelectLabel>
                                {cameras.map((camera) => (
                                    <SelectItem
                                        key={camera.id}
                                        value={`camera:${camera.id}`}
                                    >
                                        {camera.name}
                                    </SelectItem>
                                ))}
                            </SelectGroup>
                        </>
                    )}
                </SelectContent>
            </Select>
        </Form.Field>
    );
}

/** How a 3D picture is drawn: as the live 3D View (Draft) or at full detail (Full). */
export type Quality3d = "draft" | "full";

/** The Export video dialog's Quality choice for a 3D picture (fork #1522). */
export function QualityChoice({
    value,
    onChange,
    className,
}: {
    value: Quality3d;
    onChange: (quality: Quality3d) => void;
    className?: string;
}) {
    const { t } = useTranslate();
    const name = (quality: Quality3d) =>
        t(
            quality === "full"
                ? "exportCoordinates.videoQualityFull"
                : "exportCoordinates.videoQualityDraft",
        );
    return (
        <Form.Field
            name="quality3d"
            className={`flex w-full flex-col gap-4 ${className ?? ""}`}
        >
            <div className="flex w-full items-center justify-between gap-12">
                <Form.Label className="text-body">
                    {t("exportCoordinates.videoQuality")}
                </Form.Label>
                <Select
                    value={value}
                    onValueChange={(next) => onChange(next as Quality3d)}
                >
                    <SelectTriggerButton
                        label={name(value)}
                        className="w-[14rem] whitespace-nowrap"
                        data-testid="video-quality"
                    />
                    <SelectContent>
                        <SelectItem value="full">{name("full")}</SelectItem>
                        <SelectItem value="draft">{name("draft")}</SelectItem>
                    </SelectContent>
                </Select>
            </div>
            <p className="text-sub text-text/60">
                {t(
                    value === "full"
                        ? "exportCoordinates.videoQualityFullHint"
                        : "exportCoordinates.videoQualityDraftHint",
                )}
            </p>
        </Form.Field>
    );
}
