import type { DiffHunk } from '../analysis/core-differ.mts';
import type { TwigBlockStructure } from './twig-structure.mts';

const BLOCK_TAG_PATTERN = /\{%[-~]?\s*(?:endblock\b.*?|block\s+(\w+)(.*?))[-~]?%\}/g;

interface ColumnRange {
    start: number;
    end: number;
}

interface BlockColumns {
    name: string;
    tags: ColumnRange;
    content: ColumnRange;
}

export interface ChangedTwigLine {
    line: number;
    text: string;
    changedColumns: ColumnRange | null;
}

interface ChangedTwigLines {
    removed: ChangedTwigLine[];
    added: ChangedTwigLine[];
}

const findIndentation = (text: string): number => text.length - text.trimStart().length;

const compareLines = (removedText: string, addedText: string): { removed: ColumnRange; added: ColumnRange } => {
    const removedStart = findIndentation(removedText);
    const addedStart = findIndentation(addedText);
    const removed = removedText.trim();
    const added = addedText.trim();
    const sharedLength = Math.min(removed.length, added.length);
    let prefixLength = 0;
    let suffixLength = 0;

    while (prefixLength < sharedLength && removed[prefixLength] === added[prefixLength]) {
        prefixLength++;
    }

    while (
        suffixLength < sharedLength - prefixLength &&
        removed.at(-1 - suffixLength) === added.at(-1 - suffixLength)
    ) {
        suffixLength++;
    }

    return {
        removed: { start: removedStart + prefixLength, end: removedStart + removed.length - suffixLength },
        added: { start: addedStart + prefixLength, end: addedStart + added.length - suffixLength },
    };
};

export const collectChangedTwigLines = (hunk: DiffHunk): ChangedTwigLines => {
    const changedLines: ChangedTwigLines = { removed: [], added: [] };
    let run: ChangedTwigLines = { removed: [], added: [] };

    const finishRun = (): void => {
        if (run.removed.length === run.added.length) {
            run.removed.forEach((removedLine, index) => {
                const addedLine = run.added[index];
                const columns = compareLines(removedLine.text, addedLine.text);

                removedLine.changedColumns = columns.removed;
                addedLine.changedColumns = columns.added;
            });
        }

        changedLines.removed.push(...run.removed);
        changedLines.added.push(...run.added);
        run = { removed: [], added: [] };
    };

    for (const diffLine of hunk.lines) {
        const text = diffLine.slice(1);

        if (diffLine[0] === '-') {
            const line = hunk.removedLineNumbers[changedLines.removed.length + run.removed.length];

            run.removed.push({ line, text, changedColumns: null });
        } else if (diffLine[0] === '+') {
            const line = hunk.addedLineNumbers[changedLines.added.length + run.added.length];

            run.added.push({ line, text, changedColumns: null });
        } else {
            finishRun();
        }
    }

    finishRun();

    return changedLines;
};

const findBlockColumns = (text: string): BlockColumns[] => {
    const blocks: BlockColumns[] = [];
    const openBlocks: BlockColumns[] = [];

    for (const match of text.matchAll(BLOCK_TAG_PATTERN)) {
        const [tag, name, inlineValue = ''] = match;
        const tagEnd = match.index + tag.length;

        if (name === undefined) {
            const closedBlock = openBlocks.pop();

            if (closedBlock !== undefined) {
                closedBlock.tags.end = tagEnd;
                closedBlock.content.end = match.index;
            }

            continue;
        }

        const isInline = inlineValue.trim() !== '';
        const block = {
            name,
            tags: { start: match.index, end: isInline ? tagEnd : text.length },
            content: { start: isInline ? match.index : tagEnd, end: isInline ? tagEnd : text.length },
        };

        blocks.push(block);

        if (!isInline) {
            openBlocks.push(block);
        }
    }

    return blocks;
};

export const doesChangeTouchBlock = (block: TwigBlockStructure, changedLine: ChangedTwigLine): boolean => {
    const { line, text, changedColumns } = changedLine;

    if (line < block.firstLine || line > block.lastLine) {
        return false;
    }

    if (changedColumns === null || block.firstLine !== line) {
        return true;
    }

    const sameNameColumns = findBlockColumns(text).filter(({ name }) => name === block.name);

    if (sameNameColumns.length !== 1) {
        return true;
    }

    const [{ tags, content }] = sameNameColumns;

    return changedColumns.start === changedColumns.end
        ? changedColumns.start >= content.start && changedColumns.start <= content.end
        : changedColumns.start < tags.end && changedColumns.end > tags.start;
};

export const doesChangeReachPastBlock = (block: TwigBlockStructure, changedLine: ChangedTwigLine): boolean => {
    const { line, text, changedColumns } = changedLine;

    if (changedColumns === null || block.firstLine !== line || block.lastLine !== line) {
        return false;
    }

    const sameNameColumns = findBlockColumns(text).filter(({ name }) => name === block.name);

    if (sameNameColumns.length !== 1) {
        return false;
    }

    const [{ tags }] = sameNameColumns;

    return changedColumns.start < tags.start || changedColumns.end > tags.end;
};
