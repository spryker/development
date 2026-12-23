import type { ScssDeclarationChange } from '../scss/scss-finding-details.mts';
import { parseScss } from '../scss/scss-source.mts';
import {
    INCLUDE_PROPERTY,
    collectContainers,
    flattenStatements,
    omitMixinSelectors,
    readIncludeName,
    type ScssChange,
    type ScssContainer,
} from '../scss/scss-statements.mts';
import type { TwigTemplateStructure } from '../twig/twig-structure.mts';

const PATH_SEPARATOR = '\u0000';
const SELECTOR_SEPARATOR = ',';

type ScssLocator = (change: ScssDeclarationChange) => number | null;

export const findBlockLines = (structure: TwigTemplateStructure | undefined): Record<string, number> => {
    const blockLines: Record<string, number> = {};

    for (const block of structure?.blocks ?? []) {
        blockLines[block.name] ??= block.firstLine;
    }

    return blockLines;
};

const describePath = (selectorPath: readonly string[]): string => omitMixinSelectors(selectorPath).join(PATH_SEPARATOR);

const splitSelectors = (selectorList: string): string[] =>
    selectorList.split(SELECTOR_SEPARATOR).map((selector) => selector.trim());

const doShareSelector = (left: string, right: string): boolean =>
    splitSelectors(left).some((selector) => splitSelectors(right).includes(selector));

const doPathsOverlap = (left: readonly string[], right: readonly string[]): boolean =>
    left.length === right.length && left.every((segment, index) => doShareSelector(segment, right[index]));

const findContainerLine = (containers: readonly ScssContainer[], selectorPath: readonly string[]): number | null => {
    const placePath = omitMixinSelectors(selectorPath);

    if (placePath.length === 0) {
        return containers.find((container) => doPathsOverlap(container.selectorPath, selectorPath))?.line ?? null;
    }

    const places = containers.map((container) => ({ ...container, path: omitMixinSelectors(container.selectorPath) }));
    const samePlace =
        places.find(({ path }) => describePath(path) === describePath(placePath)) ??
        places.find(({ path }) => doPathsOverlap(path, placePath));

    if (samePlace !== undefined) {
        return samePlace.line;
    }

    const similarPlaces = places.filter(
        ({ path }) => path.length > 0 && doShareSelector(path[path.length - 1], placePath[placePath.length - 1]),
    );

    return similarPlaces.length === 1 ? similarPlaces[0].line : null;
};

const doesNameSameCall = (value: string, change: ScssChange): boolean =>
    [change.oldValue, change.newValue].some(
        (coreValue) => coreValue !== null && readIncludeName(coreValue) === readIncludeName(value),
    );

export const createScssLocator = (source: string): ScssLocator => {
    const { root } = parseScss(source);

    if (root === null) {
        return () => null;
    }

    const statements = flattenStatements(root, new Set());
    const containers = collectContainers(root);

    return (change) => {
        if (change.outweighedBy !== undefined) {
            return change.outweighedBy.line;
        }

        const sameStatements = statements.filter(
            (statement) =>
                statement.property === change.property &&
                describePath(statement.selectorPath) === describePath(change.selectorPath) &&
                (change.property !== INCLUDE_PROPERTY || doesNameSameCall(statement.value, change)),
        );
        const statement = sameStatements.find(({ value }) => value === change.oldValue) ?? sameStatements.at(0) ?? null;

        return statement === null ? findContainerLine(containers, change.selectorPath) : statement.line;
    };
};
