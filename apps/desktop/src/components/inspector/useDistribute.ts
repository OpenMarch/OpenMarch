import { useCallback, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { FieldProperties } from "@openmarch/core";
import {
    fieldPropertiesQueryOptions,
    useUpdateSelectedMarchersOnSelectedPage,
    type MarcherCoordinate,
} from "@/hooks/queries";

const DEFAULT_SORTING_THRESHOLD = 0.1;

const getNumericValue = (value: MarcherCoordinate["x"]) => {
    if (value == null) return 0;
    if (typeof value === "number") return value;
    const parsed = Number(value);
    return Number.isNaN(parsed) ? 0 : parsed;
};

const evenlyDistributeHorizontally = ({
    coordinates,
    fieldProperties,
    sortingThreshold = DEFAULT_SORTING_THRESHOLD,
}: {
    coordinates: MarcherCoordinate[];
    fieldProperties: FieldProperties;
    sortingThreshold?: number;
}): MarcherCoordinate[] => {
    if (coordinates.length === 0) return coordinates;

    const threshold = fieldProperties.pixelsPerStep * sortingThreshold;
    const getX = (coordinate: MarcherCoordinate) =>
        getNumericValue(coordinate.x);
    const getY = (coordinate: MarcherCoordinate) =>
        getNumericValue(coordinate.y);

    const marcherWithSmallestX = coordinates.reduce((min, coordinate) =>
        getX(coordinate) < getX(min) ? coordinate : min,
    );
    const marcherWithLargestX = coordinates.reduce((max, coordinate) =>
        getX(coordinate) > getX(max) ? coordinate : max,
    );
    const slopeDirection =
        getY(marcherWithSmallestX) < getY(marcherWithLargestX) ? 1 : -1;

    const sorted = [...coordinates].sort((a, b) => {
        const xDiff = Math.abs(getX(a) - getX(b));
        if (xDiff < threshold)
            return slopeDirection > 0 ? getY(a) - getY(b) : getY(b) - getY(a);
        return getX(a) - getX(b);
    });

    const firstX = getX(sorted[0]);
    const lastX = getX(sorted[sorted.length - 1]);
    const totalWidth = lastX - firstX;
    const spaceBetween =
        sorted.length > 1 ? totalWidth / (sorted.length - 1) : 0;

    const updatedX = new Map<number, number>();
    sorted.forEach((coordinate, index) => {
        updatedX.set(coordinate.marcher_id, firstX + index * spaceBetween);
    });

    return coordinates.map((coordinate) => {
        const newX = updatedX.get(coordinate.marcher_id);
        if (newX == null) return coordinate;
        return {
            ...coordinate,
            x: newX,
        };
    });
};

const evenlyDistributeVertically = ({
    coordinates,
    fieldProperties,
    sortingThreshold = DEFAULT_SORTING_THRESHOLD,
}: {
    coordinates: MarcherCoordinate[];
    fieldProperties: FieldProperties;
    sortingThreshold?: number;
}): MarcherCoordinate[] => {
    if (coordinates.length === 0) return coordinates;

    const threshold = fieldProperties.pixelsPerStep * sortingThreshold;
    const getX = (coordinate: MarcherCoordinate) =>
        getNumericValue(coordinate.x);
    const getY = (coordinate: MarcherCoordinate) =>
        getNumericValue(coordinate.y);

    const marcherWithSmallestY = coordinates.reduce((min, coordinate) =>
        getY(coordinate) < getY(min) ? coordinate : min,
    );
    const marcherWithLargestY = coordinates.reduce((max, coordinate) =>
        getY(coordinate) > getY(max) ? coordinate : max,
    );
    const slopeDirection =
        getX(marcherWithSmallestY) < getX(marcherWithLargestY) ? 1 : -1;

    const sorted = [...coordinates].sort((a, b) => {
        const yDiff = Math.abs(getY(a) - getY(b));
        if (yDiff < threshold)
            return slopeDirection > 0 ? getX(a) - getX(b) : getX(b) - getX(a);
        return getY(a) - getY(b);
    });

    const firstY = getY(sorted[0]);
    const lastY = getY(sorted[sorted.length - 1]);
    const totalHeight = lastY - firstY;
    const spaceBetween =
        sorted.length > 1 ? totalHeight / (sorted.length - 1) : 0;

    const updatedY = new Map<number, number>();
    sorted.forEach((coordinate, index) => {
        updatedY.set(coordinate.marcher_id, firstY + index * spaceBetween);
    });

    return coordinates.map((coordinate) => {
        const newY = updatedY.get(coordinate.marcher_id);
        if (newY == null) return coordinate;
        return {
            ...coordinate,
            y: newY,
        };
    });
};

/**
 * Spacing the selection evenly, side to side and front to back: between the two outer performers,
 * or that many steps apart from the first when a number is typed.
 */
export function useDistribute() {
    const [horizontalStepInterval, setHorizontalStepInterval] = useState("");
    const [verticalStepInterval, setVerticalStepInterval] = useState("");
    const { mutate: updateSelectedMarchers } =
        useUpdateSelectedMarchersOnSelectedPage();
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const distributionDisabled = !fieldProperties;

    const parseStepInterval = useCallback((value: string) => {
        const trimmed = value.trim();
        if (!trimmed) return undefined;
        const parsed = Number(trimmed);
        if (!Number.isFinite(parsed) || parsed <= 0) return undefined;
        return parsed;
    }, []);

    const handleHorizontalDistribute = useCallback(() => {
        updateSelectedMarchers(({ currentCoordinates }) => {
            if (currentCoordinates.length === 0) return currentCoordinates;
            const stepValue = parseStepInterval(horizontalStepInterval);

            if (!fieldProperties) return currentCoordinates;

            if (!stepValue) {
                return evenlyDistributeHorizontally({
                    coordinates: currentCoordinates,
                    fieldProperties,
                });
            }

            const interval = stepValue * fieldProperties.pixelsPerStep;
            const leftToRightMarchers = currentCoordinates.sort(
                (a, b) => a.x - b.x,
            );
            if (leftToRightMarchers.length === 0) return currentCoordinates;

            const startingX = Number(leftToRightMarchers[0].x);
            return leftToRightMarchers.map((coordinate, index) => ({
                ...coordinate,
                x: startingX + index * interval,
            }));
        });
    }, [
        fieldProperties,
        horizontalStepInterval,
        parseStepInterval,
        updateSelectedMarchers,
    ]);

    const handleVerticalDistribute = useCallback(() => {
        updateSelectedMarchers(({ currentCoordinates }) => {
            if (currentCoordinates.length === 0) return currentCoordinates;
            const stepValue = parseStepInterval(verticalStepInterval);

            if (!fieldProperties) return currentCoordinates;

            if (!stepValue) {
                return evenlyDistributeVertically({
                    coordinates: currentCoordinates,
                    fieldProperties,
                });
            }

            const interval = stepValue * fieldProperties.pixelsPerStep;
            const topToBottomMarchers = currentCoordinates.sort(
                (a, b) => a.y - b.y,
            );
            if (topToBottomMarchers.length === 0) return currentCoordinates;

            const startingY = Number(topToBottomMarchers[0].y);
            return topToBottomMarchers.map((coordinate, index) => ({
                ...coordinate,
                y: startingY + index * interval,
            }));
        });
    }, [
        fieldProperties,
        parseStepInterval,
        updateSelectedMarchers,
        verticalStepInterval,
    ]);

    return {
        horizontalStepInterval,
        setHorizontalStepInterval,
        verticalStepInterval,
        setVerticalStepInterval,
        distributionDisabled,
        handleHorizontalDistribute,
        handleVerticalDistribute,
    };
}
