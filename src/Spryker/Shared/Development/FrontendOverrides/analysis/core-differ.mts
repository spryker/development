import { identifyHunks } from './change-identity.mts';
import { runGitAllowingExitCodes } from '../history/git-process-runner.mts';
import { withTemporaryContentFiles } from '../history/temporary-content-files.mts';

const DIFF_ARGUMENTS = [
    '-c',
    'diff.suppressBlankEmpty=false',
    'diff',
    '--no-index',
    '--diff-algorithm=myers',
    '--indent-heuristic',
    '--inter-hunk-context=0',
    '--no-color',
    '--no-ext-diff',
    '--no-textconv',
    '--text',
    '--ignore-blank-lines',
    '--unified=3',
    '--',
];
const DIFF_EXIT_CODES = [0, 1];
const HUNK_START = '@@ ';
const HUNK_HEADER_PATTERN = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/;
const NO_NEWLINE_MARKER = '\\';
const LINE_SEPARATOR = '\n';
const EDGE_WHITESPACE_PATTERN = /^[ \t\v\f\r]+|[ \t\v\f\r]+$/g;

export interface DiffHunkContent {
    oldStart: number;
    oldLineCount: number;
    newStart: number;
    newLineCount: number;
    lines: string[];
    removedLineNumbers: number[];
    addedLineNumbers: number[];
}

export interface DiffHunk extends DiffHunkContent {
    id: string;
}

export const trimLineEdges = (line: string): string => line.replace(EDGE_WHITESPACE_PATTERN, '');

const normalizeWhitespace = (content: string): string =>
    content.split(LINE_SEPARATOR).map(trimLineEdges).join(LINE_SEPARATOR);

const readLineCount = (captured: string | undefined): number =>
    captured === undefined || captured === '' ? 1 : Number(captured);

interface OriginalLines {
    old: readonly string[];
    new: readonly string[];
}

const createHunk = (
    oldStart: number,
    oldLineCount: number,
    newStart: number,
    newLineCount: number,
    diffLines: string[],
    originalLines: OriginalLines,
): DiffHunkContent => {
    let oldLine = oldLineCount === 0 ? oldStart + 1 : oldStart;
    let newLine = newLineCount === 0 ? newStart + 1 : newStart;
    const lines: string[] = [];
    const removedLineNumbers: number[] = [];
    const addedLineNumbers: number[] = [];

    for (const line of diffLines) {
        if (line[0] === '-') {
            lines.push(`-${originalLines.old[oldLine - 1]}`);
            removedLineNumbers.push(oldLine++);
        } else if (line[0] === '+') {
            lines.push(`+${originalLines.new[newLine - 1]}`);
            addedLineNumbers.push(newLine++);
        } else {
            lines.push(` ${originalLines.new[newLine - 1]}`);
            oldLine++;
            newLine++;
        }
    }

    return { oldStart, oldLineCount, newStart, newLineCount, lines, removedLineNumbers, addedLineNumbers };
};

const parseHunks = (output: string, originalLines: OriginalLines): DiffHunkContent[] => {
    const hunks: DiffHunkContent[] = [];

    const blocks: string[][] = [];

    for (const line of output.split(LINE_SEPARATOR)) {
        if (line.startsWith(HUNK_START)) {
            blocks.push([line]);
        } else {
            blocks.at(-1)?.push(line);
        }
    }

    for (const [header, ...blockLines] of blocks) {
        const matches = HUNK_HEADER_PATTERN.exec(header);

        if (matches === null) {
            continue;
        }

        const bodyLines = blockLines.filter((line) => line !== '' && !line.startsWith(NO_NEWLINE_MARKER));

        hunks.push(
            createHunk(
                Number(matches[1]),
                readLineCount(matches[2]),
                Number(matches[3]),
                readLineCount(matches[4]),
                bodyLines,
                originalLines,
            ),
        );
    }

    return hunks;
};

export const describeHunkHeader = (hunk: DiffHunk): string =>
    `@@ -${hunk.oldStart},${hunk.oldLineCount} +${hunk.newStart},${hunk.newLineCount} @@`;

export const diffCoreContents = async (
    corePath: string,
    oldContent: string,
    newContent: string,
): Promise<DiffHunk[]> => {
    const normalizedOldContent = normalizeWhitespace(oldContent);
    const normalizedNewContent = normalizeWhitespace(newContent);

    if (normalizedOldContent === normalizedNewContent) {
        return [];
    }

    const result = await withTemporaryContentFiles([normalizedOldContent, normalizedNewContent], (paths) =>
        runGitAllowingExitCodes([...DIFF_ARGUMENTS, ...paths], { allowedExitCodes: DIFF_EXIT_CODES }),
    );

    return identifyHunks(
        corePath,
        parseHunks(result.output.toString('utf8'), {
            old: oldContent.split(LINE_SEPARATOR),
            new: newContent.split(LINE_SEPARATOR),
        }),
        newContent,
    );
};
