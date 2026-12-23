import { createHash } from 'node:crypto';
import type { DiffHunk, DiffHunkContent } from './core-differ.mts';
import type { ScssChange, ScssStatementChange } from '../scss/scss-statements.mts';

const HASH_LENGTH = 12;
const LINE_SEPARATOR = '\n';

export const hashText = (text: string): string => createHash('sha256').update(text).digest('hex').slice(0, HASH_LENGTH);

const groupByHash = <Item,>(items: readonly Item[], describe: (item: Item) => string): Map<string, Item[]> => {
    const groups = new Map<string, Item[]>();

    for (const item of items) {
        const hash = hashText(describe(item));

        groups.set(hash, [...(groups.get(hash) ?? []), item]);
    }

    return groups;
};

const describeHunk = (corePath: string, hunk: DiffHunkContent): string =>
    [corePath, ...hunk.lines].join(LINE_SEPARATOR);

const findOwnPlace = (hunk: DiffHunkContent): number => (hunk.newLineCount === 0 ? hunk.newStart : hunk.newStart - 1);

const describeSurroundings = (
    place: number,
    placeLength: number,
    coreLines: readonly string[],
    distance: number,
): string =>
    JSON.stringify([
        coreLines.slice(Math.max(0, place - distance), place),
        coreLines.slice(place + placeLength, place + placeLength + distance),
    ]);

const findPlaces = (newSideLines: readonly string[], coreLines: readonly string[]): number[] =>
    newSideLines.length === 0
        ? []
        : coreLines.flatMap((_, start) =>
              newSideLines.every((line, offset) => coreLines[start + offset] === line) ? [start] : [],
          );

const describeDistinctSurroundings = (
    hunk: DiffHunkContent,
    otherPlaces: readonly number[],
    coreLines: readonly string[],
): string | null => {
    if (otherPlaces.length === 0) {
        return null;
    }

    const ownPlace = findOwnPlace(hunk);

    for (let distance = 1; distance < coreLines.length; distance++) {
        const ownSurroundings = describeSurroundings(ownPlace, hunk.newLineCount, coreLines, distance);

        if (
            otherPlaces.every(
                (place) => describeSurroundings(place, hunk.newLineCount, coreLines, distance) !== ownSurroundings,
            )
        ) {
            return ownSurroundings;
        }
    }

    return describeSurroundings(ownPlace, hunk.newLineCount, coreLines, coreLines.length);
};

export const identifyHunks = (
    corePath: string,
    hunks: readonly DiffHunkContent[],
    newCoreSource: string,
): DiffHunk[] => {
    const coreLines = newCoreSource.split(LINE_SEPARATOR);

    return hunks.map((hunk) => {
        const hash = hashText(describeHunk(corePath, hunk));
        const newSideLines = hunk.lines.filter((line) => line[0] !== '-').map((line) => line.slice(1));
        const ownPlace = findOwnPlace(hunk);
        const sameHunkPlaces = hunks
            .filter((other) => other !== hunk && hashText(describeHunk(corePath, other)) === hash)
            .map(findOwnPlace);
        const otherPlaces = [...new Set([...findPlaces(newSideLines, coreLines), ...sameHunkPlaces])].filter(
            (place) => place !== ownPlace,
        );
        const surroundings = describeDistinctSurroundings(hunk, otherPlaces, coreLines);

        return { id: surroundings === null ? hash : hashText([hash, surroundings].join(LINE_SEPARATOR)), ...hunk };
    });
};

const describeScssChange = (corePath: string, change: ScssStatementChange): string =>
    [
        corePath,
        ...change.selectorPath,
        change.property,
        change.change,
        change.oldValue ?? '',
        change.newValue ?? '',
    ].join(LINE_SEPARATOR);

export const identifyScssChanges = (corePath: string, changes: readonly ScssStatementChange[]): ScssChange[] => {
    const ids = new Map<ScssStatementChange, string>();

    for (const [hash, sameChanges] of groupByHash(changes, (change) => describeScssChange(corePath, change))) {
        sameChanges.forEach((change, index) =>
            ids.set(
                change,
                sameChanges.length === 1
                    ? hash
                    : hashText([hash, `${index + 1} of ${sameChanges.length}`].join(LINE_SEPARATOR)),
            ),
        );
    }

    return changes.map((change) => ({ id: ids.get(change)!, ...change }));
};
