import { doesChangeReachPastBlock, doesChangeTouchBlock, type ChangedTwigLine } from './twig-changed-lines.mts';
import type { TwigAssignmentStructure, TwigBlockStructure, TwigTemplateStructure } from './twig-structure.mts';

export interface TwigBlockMap {
    extendsAnotherTemplate: boolean;
    blocks: TwigBlockStructure[];
    embeddedBlocks: TwigBlockStructure[];
    assignments: TwigAssignmentStructure[];
    findByName(name: string): TwigBlockStructure | null;
    findBlockFunctionCallers(name: string): TwigBlockStructure[];
    findEnclosingChainOfBlock(block: TwigBlockStructure): TwigBlockStructure[];
    findEnclosingChainsOfLine(changedLine: ChangedTwigLine): TwigBlockStructure[][];
}

export const doesBlockCoverLine = (block: TwigBlockStructure, line: number): boolean =>
    line >= block.firstLine && line <= block.lastLine;

const climbToOutermost = (
    innermost: TwigBlockStructure,
    coveringBlocks: ReadonlyMap<string, TwigBlockStructure>,
): TwigBlockStructure[] => {
    const chain = [innermost];
    let enclosingName = innermost.parentBlock;

    while (enclosingName !== null && coveringBlocks.has(enclosingName)) {
        const enclosingBlock = coveringBlocks.get(enclosingName)!;

        chain.push(enclosingBlock);
        enclosingName = enclosingBlock.parentBlock;
    }

    return chain.reverse();
};

export const createTwigBlockMap = (structure: TwigTemplateStructure): TwigBlockMap => {
    const blocks = structure.blocks.filter((block) => !block.embedded);
    const embeddedBlocks = structure.blocks.filter((block) => block.embedded);

    const findByName = (name: string): TwigBlockStructure | null => blocks.find((block) => block.name === name) ?? null;

    return {
        extendsAnotherTemplate: structure.extendsTemplate !== null,
        blocks,
        embeddedBlocks,
        assignments: structure.assignments,
        findByName,

        findBlockFunctionCallers: (name) =>
            blocks.filter((block) => block.name !== name && block.callsBlockFunction.includes(name)),

        findEnclosingChainOfBlock: (block) => {
            const chain = [block];

            for (
                let enclosingBlock = block.parentBlock === null ? null : findByName(block.parentBlock);
                enclosingBlock !== null && !chain.includes(enclosingBlock);
                enclosingBlock = enclosingBlock.parentBlock === null ? null : findByName(enclosingBlock.parentBlock)
            ) {
                chain.push(enclosingBlock);
            }

            return chain.reverse();
        },

        findEnclosingChainsOfLine: (changedLine) => {
            const coveringBlocks = new Map<string, TwigBlockStructure>();

            for (const block of blocks.filter((candidate) => doesChangeTouchBlock(candidate, changedLine))) {
                coveringBlocks.set(block.name, block);
            }

            const enclosingNames = new Set([...coveringBlocks.values()].map((block) => block.parentBlock ?? ''));
            const chains = [...coveringBlocks.values()]
                .filter((block) => !enclosingNames.has(block.name))
                .flatMap((block) => {
                    const chain = climbToOutermost(block, coveringBlocks);

                    return doesChangeReachPastBlock(block, changedLine) ? [chain, chain.slice(0, -1)] : [chain];
                });

            return chains.length === 0 ? [[]] : chains;
        },
    };
};
