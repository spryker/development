import { trimLineEdges, type DiffHunk } from './core-differ.mts';
import type { ClassifiedHunk } from './override-finding.mts';

const CLOSING_LINE_PATTERN = /^(?:\{%-?\s*(?:end\w*|else|elseif\b.*)\s*-?%\}|<\/[\w-]+>|[{}()[\];,]+)$/;
const LINE_TOKEN_PATTERN = /'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"|`(?:[^`\\]|\\.)*`|\w+|\s+|[^\w\s]/g;
const FINE_TOKEN_PATTERN = /\w+|\s+|[^\w\s]/g;
const QUOTED_TOKEN_PATTERN = /^['"`]/;
const TEMPLATE_CODE_PATTERN = /\{\{|\{%|\{#|\$\{/;
const WORD_PATTERN = /[$-]*\w[\w$-]*/g;
const EXTENDS_TAG_PATTERN = /^\{%-?\s*extends\b/;
const CONTEXT_TOKEN_COUNT = 4;
const TWIG_TAG_PATTERN = /\{%-?.*?-?%\}/;

export const CORE_CHANGE_PRESENCE = {
    pending: 'pending',
    held: 'held',
    notApplicable: 'not-applicable',
} as const;

export type CoreChangePresence = (typeof CORE_CHANGE_PRESENCE)[keyof typeof CORE_CHANGE_PRESENCE];

interface ChangedFragments {
    removed: string;
    added: string;
    addedInContext: string;
}

interface ChangeRun {
    removedLines: string[];
    addedLines: string[];
    newLineBefore: number;
    newLineAfter: number;
}

interface RunPlaces {
    total: number;
    besideOneAnchor: number;
    besideBothAnchors: number;
}

interface ComparedSources {
    coreLines: string[];
    coreFilledLines: string[];
    coreLineSet: ReadonlySet<string>;
    projectLines: string[];
    projectLineSet: ReadonlySet<string>;
    projectText: string;
    projectWords: ReadonlySet<string>;
}

const isAnchorLine = (line: string): boolean => line !== '' && !CLOSING_LINE_PATTERN.test(line);

const isFilledLine = (line: string): boolean => line !== '';

const splitLines = (source: string): string[] => source.split('\n').map(trimLineEdges);

const findWords = (text: string): string[] => text.match(WORD_PATTERN) ?? [];

const collectChangeRuns = (hunk: DiffHunk): ChangeRun[] => {
    const runs: ChangeRun[] = [];
    let newLine = hunk.newLineCount === 0 ? hunk.newStart + 1 : hunk.newStart;
    let currentRun: ChangeRun | null = null;

    for (const line of hunk.lines) {
        const marker = line[0];

        if (marker !== '-' && marker !== '+') {
            currentRun = null;
            newLine++;

            continue;
        }

        if (currentRun === null) {
            currentRun = { removedLines: [], addedLines: [], newLineBefore: newLine - 1, newLineAfter: newLine };
            runs.push(currentRun);
        }

        if (marker === '-') {
            currentRun.removedLines.push(trimLineEdges(line.slice(1)));
        } else {
            currentRun.addedLines.push(trimLineEdges(line.slice(1)));
            newLine++;
            currentRun.newLineAfter = newLine;
        }
    }

    return runs;
};

const findAnchorBefore = (lines: readonly string[], index: number): string | null => {
    for (let position = index; position >= 0; position--) {
        if (isAnchorLine(lines[position])) {
            return lines[position];
        }
    }

    return null;
};

const findAnchorFrom = (lines: readonly string[], index: number): string | null => {
    for (let position = index; position < lines.length; position++) {
        if (isAnchorLine(lines[position])) {
            return lines[position];
        }
    }

    return null;
};

const hasAnchorLine = (run: ChangeRun): boolean =>
    run.removedLines.some(isAnchorLine) || run.addedLines.some(isAnchorLine);

const selectEvidenceRuns = (runs: ChangeRun[]): ChangeRun[] => {
    const evidenceRuns = runs.filter(hasAnchorLine);

    return evidenceRuns.length > 0 ? evidenceRuns : runs;
};

const findRunPlaces = (
    addedLines: readonly string[],
    anchorBefore: string | null,
    anchorAfter: string | null,
    lines: readonly string[],
): RunPlaces => {
    const agreeingAnchorCounts = lines.flatMap((_, start) =>
        addedLines.every((line, offset) => lines[start + offset] === line)
            ? [
                  Number(findAnchorBefore(lines, start - 1) === anchorBefore) +
                      Number(findAnchorFrom(lines, start + addedLines.length) === anchorAfter),
              ]
            : [],
    );

    return {
        total: agreeingAnchorCounts.length,
        besideOneAnchor: agreeingAnchorCounts.filter((count) => count > 0).length,
        besideBothAnchors: agreeingAnchorCounts.filter((count) => count === 2).length,
    };
};

const isAddedRunInProject = (
    addedLines: readonly string[],
    anchorBefore: string | null,
    anchorAfter: string | null,
    { coreFilledLines, projectLines }: ComparedSources,
): boolean => {
    const corePlaces = findRunPlaces(addedLines, anchorBefore, anchorAfter, coreFilledLines);
    const projectPlaces = findRunPlaces(addedLines, anchorBefore, anchorAfter, projectLines);

    return (
        (projectPlaces.besideBothAnchors > 0 && projectPlaces.besideBothAnchors >= corePlaces.besideBothAnchors) ||
        (projectPlaces.besideOneAnchor > 0 && projectPlaces.total >= corePlaces.total)
    );
};

const countAdjacentAnchors = (
    anchorBefore: string | null,
    anchorAfter: string | null,
    lines: readonly string[],
): number => {
    const anchors = [null, ...lines.filter(isAnchorLine), null];

    return anchors.slice(1).filter((anchor, index) => anchors[index] === anchorBefore && anchor === anchorAfter).length;
};

const isRemovedRunGoneFromProject = (
    anchorBefore: string | null,
    anchorAfter: string | null,
    { coreFilledLines, projectLines }: ComparedSources,
): boolean => {
    const projectCount = countAdjacentAnchors(anchorBefore, anchorAfter, projectLines);

    return projectCount > 0 && projectCount >= countAdjacentAnchors(anchorBefore, anchorAfter, coreFilledLines);
};

const isRunInProject = (run: ChangeRun, sources: ComparedSources): boolean => {
    const { coreLines, coreLineSet, projectLineSet } = sources;
    const addedLines = run.addedLines.filter(isFilledLine);
    const meaningfulRemovedLines = run.removedLines.filter(isAnchorLine);
    const distinctiveRemovedLines = meaningfulRemovedLines.filter((line) => !coreLineSet.has(line));

    if (distinctiveRemovedLines.some((line) => projectLineSet.has(line))) {
        return false;
    }

    const anchorBefore = findAnchorBefore(coreLines, run.newLineBefore - 1);
    const anchorAfter = findAnchorFrom(coreLines, run.newLineAfter - 1);

    if (addedLines.length > 0) {
        return addedLines.some(isAnchorLine) && isAddedRunInProject(addedLines, anchorBefore, anchorAfter, sources);
    }

    return meaningfulRemovedLines.length > 0 && isRemovedRunGoneFromProject(anchorBefore, anchorAfter, sources);
};

const isQuotedTemplateCode = (token: string): boolean =>
    QUOTED_TOKEN_PATTERN.test(token) && TEMPLATE_CODE_PATTERN.test(token);

const tokenizeLine = (line: string): string[] =>
    (line.match(LINE_TOKEN_PATTERN) ?? []).flatMap((token) =>
        isQuotedTemplateCode(token) ? (token.match(FINE_TOKEN_PATTERN) ?? []) : [token],
    );

const findChangedFragments = (removedLine: string, addedLine: string): ChangedFragments => {
    const removedTokens = tokenizeLine(removedLine);
    const addedTokens = tokenizeLine(addedLine);
    const sharedLength = Math.min(removedTokens.length, addedTokens.length);
    let prefixLength = 0;
    let suffixLength = 0;

    while (prefixLength < sharedLength && removedTokens[prefixLength] === addedTokens[prefixLength]) {
        prefixLength++;
    }

    while (
        suffixLength < sharedLength - prefixLength &&
        removedTokens[removedTokens.length - 1 - suffixLength] === addedTokens[addedTokens.length - 1 - suffixLength]
    ) {
        suffixLength++;
    }

    return {
        removed: removedTokens
            .slice(prefixLength, removedTokens.length - suffixLength)
            .join('')
            .trim(),
        added: addedTokens
            .slice(prefixLength, addedTokens.length - suffixLength)
            .join('')
            .trim(),
        addedInContext: addedTokens
            .slice(
                Math.max(0, prefixLength - CONTEXT_TOKEN_COUNT),
                addedTokens.length - Math.max(0, suffixLength - CONTEXT_TOKEN_COUNT),
            )
            .join('')
            .trim(),
    };
};

const areReplacedWordsInProject = (removed: string, added: string, projectWords: ReadonlySet<string>): boolean => {
    const addedWords = new Set(findWords(added));
    const removedWords = findWords(removed);
    const replacedWords = removedWords.filter((word) => !addedWords.has(word));
    const tellingWords = replacedWords.length > 0 ? replacedWords : removedWords;

    return tellingWords.length > 0 && tellingWords.every((word) => projectWords.has(word));
};

const judgeChangedLine = (removedLine: string, addedLine: string, sources: ComparedSources): CoreChangePresence => {
    const removedSegments = removedLine.split(TWIG_TAG_PATTERN);
    const addedSegments = addedLine.split(TWIG_TAG_PATTERN);

    if (removedSegments.length > 1 && removedSegments.length === addedSegments.length) {
        const changedSegmentIndexes = removedSegments.flatMap((segment, index) =>
            segment === addedSegments[index] ? [] : [index],
        );

        if (changedSegmentIndexes.length > 1) {
            return combinePresences(
                changedSegmentIndexes.map((index) =>
                    judgeChangedFragment(removedSegments[index].trim(), addedSegments[index].trim(), sources),
                ),
            );
        }
    }

    return judgeChangedFragment(removedLine, addedLine, sources);
};

const judgeChangedFragment = (
    removedLine: string,
    addedLine: string,
    { projectText, projectWords }: ComparedSources,
): CoreChangePresence => {
    const { removed, added, addedInContext } = findChangedFragments(removedLine, addedLine);

    if (removed === '') {
        return projectText.includes(addedInContext) ? CORE_CHANGE_PRESENCE.held : CORE_CHANGE_PRESENCE.pending;
    }

    if (added.includes(removed)) {
        return projectText.includes(added) ? CORE_CHANGE_PRESENCE.held : CORE_CHANGE_PRESENCE.pending;
    }

    const projectTextWithoutAdded = added === '' ? projectText : projectText.split(added).join('\n');

    if (projectTextWithoutAdded.includes(removed) || areReplacedWordsInProject(removed, added, projectWords)) {
        return CORE_CHANGE_PRESENCE.pending;
    }

    return added === '' || projectText.includes(added) ? CORE_CHANGE_PRESENCE.held : CORE_CHANGE_PRESENCE.notApplicable;
};

export const combinePresences = (presences: readonly CoreChangePresence[]): CoreChangePresence => {
    if (presences.includes(CORE_CHANGE_PRESENCE.pending)) {
        return CORE_CHANGE_PRESENCE.pending;
    }

    return presences.includes(CORE_CHANGE_PRESENCE.held)
        ? CORE_CHANGE_PRESENCE.held
        : CORE_CHANGE_PRESENCE.notApplicable;
};

const judgeRun = (run: ChangeRun, sources: ComparedSources): CoreChangePresence => {
    if (isRunInProject(run, sources)) {
        return CORE_CHANGE_PRESENCE.held;
    }

    const removedLines = run.removedLines.filter(isFilledLine);
    const addedLines = run.addedLines.filter(isFilledLine);

    if (removedLines.length === 0 || removedLines.length !== addedLines.length) {
        return CORE_CHANGE_PRESENCE.pending;
    }

    return combinePresences(
        removedLines.map((removedLine, index) => judgeChangedLine(removedLine, addedLines[index], sources)),
    );
};

const compareSources = (projectSource: string, coreToSource: string): ComparedSources => {
    const coreLines = splitLines(coreToSource);
    const projectLines = splitLines(projectSource).filter(isFilledLine);
    const projectText = projectLines.join('\n');

    return {
        coreLines,
        coreFilledLines: coreLines.filter(isFilledLine),
        coreLineSet: new Set(coreLines),
        projectLines,
        projectLineSet: new Set(projectLines),
        projectText,
        projectWords: new Set(projectLines.filter((line) => !EXTENDS_TAG_PATTERN.test(line)).flatMap(findWords)),
    };
};

export const isSameText = (projectSource: string, coreToSource: string): boolean => {
    const { coreFilledLines, projectText } = compareSources(projectSource, coreToSource);

    return coreFilledLines.join('\n') === projectText;
};

export const judgeHunks = (
    hunks: readonly ClassifiedHunk[],
    projectSource: string,
    coreToSource: string,
): CoreChangePresence[] => {
    const sources = compareSources(projectSource, coreToSource);

    return hunks.map(({ hunk }) =>
        combinePresences(selectEvidenceRuns(collectChangeRuns(hunk)).map((run) => judgeRun(run, sources))),
    );
};
