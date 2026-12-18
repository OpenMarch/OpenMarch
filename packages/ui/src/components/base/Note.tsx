import React from "react";
import { cn } from "../../utils";
import {
    InfoIcon,
    CheckCircleIcon,
    WarningIcon,
    SealWarningIcon,
    BugBeetleIcon,
} from "@phosphor-icons/react";

export const InfoNote = ({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) => {
    return (
        <div
            className={cn(
                "flex h-fit w-fit items-center gap-8 px-4 py-2",
                className,
            )}
        >
            <InfoIcon size={24} />
            <p className="text-body leading-[130%]">{children}</p>
        </div>
    );
};

export const SuccessNote = ({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) => {
    return (
        <div
            className={cn(
                "flex h-fit w-fit items-center gap-8 px-4 py-2",
                className,
            )}
        >
            <CheckCircleIcon size={24} className="text-green" />
            <p className="text-body leading-[130%]">{children}</p>
        </div>
    );
};

export const WarningNote = ({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) => {
    return (
        <div
            className={cn(
                "flex h-fit w-fit items-center gap-8 px-4 py-2",
                className,
            )}
        >
            <WarningIcon size={24} className="text-yellow" />
            <p className="text-body leading-[130%]">{children}</p>
        </div>
    );
};

export const DangerNote = ({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) => {
    return (
        <div
            className={cn(
                "flex h-fit w-fit items-center gap-8 px-4 py-2",
                className,
            )}
        >
            <SealWarningIcon size={24} className="text-red" />
            <p className="text-body leading-[130%]">{children}</p>
        </div>
    );
};

export const BugNote = ({
    children,
    className,
}: {
    children: React.ReactNode;
    className?: string;
}) => {
    return (
        <div
            className={cn(
                "flex h-fit w-fit items-center gap-8 px-4 py-2",
                className,
            )}
        >
            <BugBeetleIcon size={24} className="text-accent" />
            <p className="text-body leading-[130%]">{children}</p>
        </div>
    );
};
