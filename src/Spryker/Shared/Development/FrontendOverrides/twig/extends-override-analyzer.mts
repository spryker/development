import type { DiffHunk } from '../analysis/core-differ.mts';
import { resolveBlockReach, type BlockReachVerdict } from './block-reach-resolver.mts';
import type { ClassifiedHunk, ReplacedVariable } from '../analysis/override-finding.mts';
import { createTwigBlockMap, doesBlockCoverLine, type TwigBlockMap } from './twig-block-map.mts';
import { collectChangedTwigLines, type ChangedTwigLine } from './twig-changed-lines.mts';
import type { TwigBlockStructure, TwigTemplateStructure } from './twig-structure.mts';
import { collectReplacedVariables, findReplacedVariables } from './twig-variable-override.mts';

const CAUSE_EMBEDDED_COPY =
    'is added by core inside a widget or embed, and the project block of the same name does not reach the embedded copy. ' +
    'Port the project change into the embedded block';

interface ExtendsAnalysisInput {
    project: TwigTemplateStructure;
    projectSource: string;
    projectBefore: TwigTemplateStructure | null;
    oldCore: TwigTemplateStructure;
    newCore: TwigTemplateStructure;
    hunks: DiffHunk[];
}

interface ExtendsAnalysis {
    hunks: ClassifiedHunk[];
    reason: string | null;
}

export const doesAnalysisReachProject = (analysis: ExtendsAnalysis): boolean =>
    analysis.hunks.every((classifiedHunk) => classifiedHunk.reachesProject);

export const collectReplacingBlockNames = (hunks: readonly ClassifiedHunk[]): string[] => [
    ...new Set(hunks.flatMap((classifiedHunk) => classifiedHunk.replacingBlockNames)),
];

const markAllHunksAsNotReaching = (hunks: DiffHunk[]): ClassifiedHunk[] =>
    hunks.map((hunk) => ({ hunk, coreBlockNames: [], replacingBlockNames: [], reachesProject: false }));

const describeReplacedVariable = ({ name, blockName, line }: ReplacedVariable): string =>
    `Block "${blockName}" sets the variable "${name}" again (line ${line}), so core uses the project value instead of its own new one.`;

const buildReason = (causes: ReadonlyMap<string, string>, hunks: readonly ClassifiedHunk[]): string | null => {
    const sentences = [
        ...collectReplacingBlockNames(hunks)
            .filter((blockName) => causes.has(blockName))
            .map((blockName) => `Block "${blockName}" ${causes.get(blockName)}.`),
        ...collectReplacedVariables(hunks).map(describeReplacedVariable),
    ];

    return sentences.length === 0 ? null : sentences.join(' ');
};

const resolveLines = (
    changedLines: ChangedTwigLine[],
    coreBlocks: TwigBlockMap,
    resolveChain: (chain: TwigBlockStructure[]) => BlockReachVerdict,
    coveringBlockNames: Set<string>,
    hidingBlockNames: Set<string>,
    causes: Map<string, string>,
): void => {
    const verdicts = new Map<string, BlockReachVerdict>();

    for (const changedLine of changedLines) {
        for (const chain of coreBlocks.findEnclosingChainsOfLine(changedLine)) {
            const chainKey = chain.map((block) => block.name).join('>');

            chain.forEach((block) => coveringBlockNames.add(block.name));

            if (!verdicts.has(chainKey)) {
                verdicts.set(chainKey, resolveChain(chain));
            }
        }
    }

    for (const verdict of verdicts.values()) {
        if (verdict.hidingBlockName === null) {
            continue;
        }

        hidingBlockNames.add(verdict.hidingBlockName);

        if (!causes.has(verdict.hidingBlockName)) {
            causes.set(verdict.hidingBlockName, verdict.cause ?? '');
        }
    }
};

const findAddedEmbeddedBlocksOverriddenByProject = (
    hunk: DiffHunk,
    projectBlocks: TwigBlockMap,
    oldCoreBlocks: TwigBlockMap,
    newCoreBlocks: TwigBlockMap,
): TwigBlockStructure[] => {
    const oldEmbeddedNames = oldCoreBlocks.embeddedBlocks.map((block) => block.name);

    return newCoreBlocks.embeddedBlocks.filter(
        (embeddedBlock) =>
            !oldEmbeddedNames.includes(embeddedBlock.name) &&
            projectBlocks.findByName(embeddedBlock.name) !== null &&
            hunk.addedLineNumbers.some((line) => doesBlockCoverLine(embeddedBlock, line)),
    );
};

interface ExtensionPointCheck {
    isOwnBlock(blockName: string): boolean;
    isOwnVariable(variableName: string): boolean;
}

const NO_OWN_EXTENSION_POINTS: ExtensionPointCheck = { isOwnBlock: () => false, isOwnVariable: () => false };

const createExtensionPointCheck = (
    projectBefore: TwigTemplateStructure | null,
    oldCoreBlocks: TwigBlockMap,
    newCoreBlocks: TwigBlockMap,
): ExtensionPointCheck => {
    if (projectBefore === null || projectBefore.error !== null) {
        return NO_OWN_EXTENSION_POINTS;
    }

    const blocksBefore = createTwigBlockMap(projectBefore);
    const isAssigned = (blocks: TwigBlockMap, variableName: string): boolean =>
        blocks.assignments.some(({ variable }) => variable === variableName);

    return {
        isOwnBlock: (blockName) =>
            newCoreBlocks.findByName(blockName) !== null &&
            oldCoreBlocks.findByName(blockName) === null &&
            blocksBefore.findByName(blockName) === null,
        isOwnVariable: (variableName) =>
            !isAssigned(oldCoreBlocks, variableName) && !isAssigned(blocksBefore, variableName),
    };
};

export const analyzeExtendsOverride = (input: ExtendsAnalysisInput): ExtendsAnalysis => {
    const undecidableTemplate = [input.project, input.oldCore, input.newCore].find(
        (template) => template.error !== null,
    );

    if (undecidableTemplate !== undefined) {
        return {
            hunks: markAllHunksAsNotReaching(input.hunks),
            reason:
                `The block rule cannot decide: ${undecidableTemplate.error} ` +
                `Treated as needs-port. Compare the core diff by hand, or fix the syntax of that template and run the report again.`,
        };
    }

    const projectBlocks = createTwigBlockMap(input.project);
    const oldCoreBlocks = createTwigBlockMap(input.oldCore);
    const newCoreBlocks = createTwigBlockMap(input.newCore);
    const extensionPoints = createExtensionPointCheck(input.projectBefore, oldCoreBlocks, newCoreBlocks);
    const causes = new Map<string, string>();
    const hunks = input.hunks.map((hunk): ClassifiedHunk => {
        const coveringBlockNames = new Set<string>();
        const hidingBlockNames = new Set<string>();
        const changedLines = collectChangedTwigLines(hunk);

        resolveLines(
            changedLines.removed,
            oldCoreBlocks,
            (chain) => resolveBlockReach(projectBlocks, oldCoreBlocks, chain),
            coveringBlockNames,
            hidingBlockNames,
            causes,
        );
        resolveLines(
            changedLines.added,
            newCoreBlocks,
            (chain) => resolveBlockReach(projectBlocks, newCoreBlocks, chain),
            coveringBlockNames,
            hidingBlockNames,
            causes,
        );

        for (const embeddedBlock of findAddedEmbeddedBlocksOverriddenByProject(
            hunk,
            projectBlocks,
            oldCoreBlocks,
            newCoreBlocks,
        )) {
            hidingBlockNames.add(embeddedBlock.name);

            if (!causes.has(embeddedBlock.name)) {
                causes.set(embeddedBlock.name, CAUSE_EMBEDDED_COPY);
            }
        }

        const replacingBlockNames = [...hidingBlockNames].filter((name) => !extensionPoints.isOwnBlock(name));
        const replacedVariables = (
            changedLines.added.length === 0
                ? findReplacedVariables(projectBlocks, input.projectSource, oldCoreBlocks, changedLines.removed)
                : findReplacedVariables(projectBlocks, input.projectSource, newCoreBlocks, changedLines.added)
        ).filter(({ name }) => !extensionPoints.isOwnVariable(name));

        return {
            hunk,
            coreBlockNames: [...coveringBlockNames],
            replacingBlockNames,
            replacedVariables,
            reachesProject: replacingBlockNames.length === 0 && replacedVariables.length === 0,
        };
    });

    return { hunks, reason: buildReason(causes, hunks) };
};
