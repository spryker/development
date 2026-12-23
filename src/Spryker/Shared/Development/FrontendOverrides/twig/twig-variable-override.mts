import type { ClassifiedHunk, ReplacedVariable } from '../analysis/override-finding.mts';
import type { TwigBlockMap } from './twig-block-map.mts';
import type { ChangedTwigLine } from './twig-changed-lines.mts';
import type { TwigAssignmentStructure } from './twig-structure.mts';

const WORD_PATTERN = /[A-Za-z_]\w*/g;
const LINE_SEPARATOR = '\n';
const TWIG_SYNTAX_WORDS: ReadonlySet<string> = new Set([
    'and',
    'block',
    'default',
    'defined',
    'embed',
    'endblock',
    'endembed',
    'endfor',
    'endif',
    'endset',
    'false',
    'for',
    'if',
    'in',
    'include',
    'is',
    'merge',
    'not',
    'null',
    'only',
    'or',
    'parent',
    'set',
    'true',
    'with',
]);

const findWords = (text: string): Set<string> => new Set(text.match(WORD_PATTERN) ?? []);

const doesSetChangedKey = (
    { variable, firstLine, lastLine }: TwigAssignmentStructure,
    projectLines: readonly string[],
    changedLines: readonly ChangedTwigLine[],
): boolean => {
    const assignmentWords = findWords(projectLines.slice(firstLine - 1, lastLine).join(LINE_SEPARATOR));

    return changedLines.some(({ text }) =>
        [...findWords(text)].some(
            (word) => word !== variable && !TWIG_SYNTAX_WORDS.has(word) && assignmentWords.has(word),
        ),
    );
};

const findChangedAssignments = (
    coreBlocks: TwigBlockMap,
    changedLines: readonly ChangedTwigLine[],
): TwigAssignmentStructure[] =>
    coreBlocks.assignments.filter((assignment) =>
        changedLines.some(({ line }) => line >= assignment.firstLine && line <= assignment.lastLine),
    );

const isReadLaterInBlock = (
    coreBlocks: TwigBlockMap,
    coreAssignment: TwigAssignmentStructure,
    blockName: string,
): boolean => {
    const coreBlock = coreBlocks.findByName(blockName);

    if (coreBlock === null || coreBlock.firstLine < coreAssignment.lastLine) {
        return false;
    }

    const enclosingNames = coreBlocks.findEnclosingChainOfBlock(coreBlock).map((block) => block.name);

    return (
        (coreAssignment.parentBlock === null || enclosingNames.includes(coreAssignment.parentBlock)) &&
        coreBlocks.blocks.some(
            (block) =>
                block.readsVariables.includes(coreAssignment.variable) &&
                coreBlocks.findEnclosingChainOfBlock(block).includes(coreBlock),
        )
    );
};

export const findReplacedVariables = (
    projectBlocks: TwigBlockMap,
    projectSource: string,
    coreBlocks: TwigBlockMap,
    changedLines: readonly ChangedTwigLine[],
): ReplacedVariable[] =>
    findChangedAssignments(coreBlocks, changedLines).flatMap((coreAssignment) =>
        projectBlocks.assignments.flatMap((projectAssignment) => {
            const { variable, parentBlock, firstLine, readsItself } = projectAssignment;

            return variable === coreAssignment.variable &&
                parentBlock !== null &&
                (!readsItself ||
                    doesSetChangedKey(projectAssignment, projectSource.split(LINE_SEPARATOR), changedLines)) &&
                isReadLaterInBlock(coreBlocks, coreAssignment, parentBlock)
                ? [
                      {
                          name: variable,
                          blockName: parentBlock,
                          line: firstLine,
                      },
                  ]
                : [];
        }),
    );

export const collectReplacedVariables = (hunks: readonly ClassifiedHunk[]): ReplacedVariable[] => [
    ...new Map(
        hunks
            .flatMap((classifiedHunk) => classifiedHunk.replacedVariables ?? [])
            .map((variable) => [`${variable.name} ${variable.line}`, variable]),
    ).values(),
];
