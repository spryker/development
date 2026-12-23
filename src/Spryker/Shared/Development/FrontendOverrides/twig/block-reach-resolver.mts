import type { TwigBlockMap } from './twig-block-map.mts';
import type { TwigBlockStructure } from './twig-structure.mts';

const REACH_STATES = { yes: 'yes', unknown: 'unknown', no: 'no' } as const;
const COMPONENT_ROOT_BLOCK_NAME = 'body';

type ReachState = (typeof REACH_STATES)[keyof typeof REACH_STATES];

export interface BlockReachVerdict {
    hidingBlockName: string | null;
    cause: string | null;
}

const CAUSE_REPLACED = 'is replaced by the project without calling parent()';
const CAUSE_CONDITIONAL = 'is replaced by the project and calls parent() only conditionally';
const CAUSE_BLOCK_FUNCTION =
    'is replaced by the project and renders blocks with block() whose name is computed, which the rule cannot follow';

const describeReplacedWithoutNestedBlock = (nestedName: string): string =>
    `${CAUSE_REPLACED}, and the replacement does not render the block "${nestedName}" that holds the change`;

const describeReplacedAncestorBlock = (changedBlockName: string): string =>
    `${CAUSE_REPLACED}; the core template inherits this block from the template it extends, ` +
    `so the core block "${changedBlockName}" that holds the change may not render inside the replacement`;

const describeNestedBlockConditional = (nestedName: string): string =>
    `is replaced by the project and renders the block "${nestedName}" that holds the change only conditionally`;

const reaches = (): BlockReachVerdict => ({ hidingBlockName: null, cause: null });

const hiddenBy = (hidingBlockName: string, cause: string): BlockReachVerdict => ({ hidingBlockName, cause });

const combineAll = (states: ReachState[]): ReachState => {
    if (states.includes(REACH_STATES.no)) {
        return REACH_STATES.no;
    }

    return states.includes(REACH_STATES.unknown) ? REACH_STATES.unknown : REACH_STATES.yes;
};

const selectBest = (states: ReachState[]): ReachState => {
    if (states.includes(REACH_STATES.yes)) {
        return REACH_STATES.yes;
    }

    return states.includes(REACH_STATES.unknown) ? REACH_STATES.unknown : REACH_STATES.no;
};

export const resolveBlockReach = (
    projectBlocks: TwigBlockMap,
    coreBlocks: TwigBlockMap,
    enclosingChain: TwigBlockStructure[],
): BlockReachVerdict => {
    const resolveCoreContentState = (blockName: string, renderedChildName: string | null): ReachState => {
        const projectBlock = projectBlocks.findByName(blockName);

        if (projectBlock === null || projectBlock.callsParent) {
            return REACH_STATES.yes;
        }

        if (projectBlock.callsParentConditionally) {
            return REACH_STATES.unknown;
        }

        if (renderedChildName === null) {
            return REACH_STATES.no;
        }

        if (projectBlock.callsBlockFunction.includes(renderedChildName)) {
            return REACH_STATES.yes;
        }

        return projectBlock.callsBlockFunction.includes(null) ? REACH_STATES.unknown : REACH_STATES.no;
    };

    const resolveRenderedState = (blockName: string, visitedNames: string[]): ReachState => {
        if (visitedNames.includes(blockName)) {
            return REACH_STATES.no;
        }

        const nextVisitedNames = [...visitedNames, blockName];
        const coreBlock = coreBlocks.findByName(blockName);
        const projectBlock = projectBlocks.findByName(blockName);
        const states: ReachState[] = [];

        if (coreBlock !== null) {
            states.push(resolveCoreSiteState(coreBlock, nextVisitedNames));
        }

        if (projectBlock !== null) {
            states.push(resolveProjectSiteState(projectBlock, coreBlock !== null, nextVisitedNames));
        }

        return selectBest(states);
    };

    const findCoreCallers = (blockName: string): TwigBlockStructure[] =>
        coreBlocks.extendsAnotherTemplate ? coreBlocks.findBlockFunctionCallers(blockName) : [];

    const doesEncloseCoreBlocks = (projectBlock: TwigBlockStructure): boolean =>
        projectBlock.name === COMPONENT_ROOT_BLOCK_NAME ||
        projectBlocks.blocks.some(
            (nestedBlock) =>
                nestedBlock !== projectBlock &&
                coreBlocks.findByName(nestedBlock.name) !== null &&
                projectBlocks.findEnclosingChainOfBlock(nestedBlock).includes(projectBlock),
        );

    const findReplacedAncestorBlocks = (blockName: string): TwigBlockStructure[] =>
        coreBlocks.extendsAnotherTemplate
            ? projectBlocks.blocks.filter(
                  (projectBlock) =>
                      projectBlock.parentBlock === null &&
                      coreBlocks.findByName(projectBlock.name) === null &&
                      !projectBlock.callsParent &&
                      !projectBlock.callsBlockFunction.includes(blockName) &&
                      projectBlocks.findBlockFunctionCallers(projectBlock.name).length === 0 &&
                      doesEncloseCoreBlocks(projectBlock),
              )
            : [];

    const resolveProjectCallerStates = (blockName: string, visitedNames: string[]): ReachState[] =>
        projectBlocks
            .findBlockFunctionCallers(blockName)
            .map((projectBlock) => resolveRenderedState(projectBlock.name, visitedNames));

    const resolveCalledState = (coreBlock: TwigBlockStructure, visitedNames: string[]): ReachState => {
        const coreCallers = findCoreCallers(coreBlock.name);

        if (coreCallers.length === 0) {
            return findReplacedAncestorBlocks(coreBlock.name).length === 0 ? REACH_STATES.yes : REACH_STATES.unknown;
        }

        const liveCallerStates = coreCallers
            .map((caller) => ({
                rendered: resolveRenderedState(caller.name, visitedNames),
                content: resolveCoreContentState(caller.name, coreBlock.name),
            }))
            .filter(({ rendered }) => rendered !== REACH_STATES.no);

        if (liveCallerStates.length > 0) {
            return combineAll(liveCallerStates.map(({ rendered, content }) => combineAll([rendered, content])));
        }

        return selectBest(resolveProjectCallerStates(coreBlock.name, visitedNames));
    };

    const resolveCoreSiteState = (coreBlock: TwigBlockStructure, visitedNames: string[]): ReachState => {
        if (coreBlock.parentBlock === null) {
            return resolveCalledState(coreBlock, visitedNames);
        }

        return selectBest([
            combineAll([
                resolveRenderedState(coreBlock.parentBlock, visitedNames),
                resolveCoreContentState(coreBlock.parentBlock, coreBlock.name),
            ]),
            ...resolveProjectCallerStates(coreBlock.name, visitedNames),
        ]);
    };

    const resolveProjectSiteState = (
        projectBlock: TwigBlockStructure,
        isDeclaredByCore: boolean,
        visitedNames: string[],
    ): ReachState => {
        if (projectBlock.parentBlock === null) {
            return isDeclaredByCore ? REACH_STATES.no : REACH_STATES.yes;
        }

        return combineAll([
            projectBlock.declaredConditionally ? REACH_STATES.unknown : REACH_STATES.yes,
            resolveRenderedState(projectBlock.parentBlock, visitedNames),
        ]);
    };

    const isDeclaredConditionallyInside = (nestedName: string, outerName: string): boolean => {
        let block = projectBlocks.findByName(nestedName);
        let isConditional = false;

        for (
            let remainingSteps = projectBlocks.blocks.length;
            remainingSteps > 0 && block !== null && block.parentBlock !== null;
            remainingSteps--
        ) {
            isConditional = isConditional || block.declaredConditionally;

            if (block.parentBlock === outerName) {
                return isConditional;
            }

            block = projectBlocks.findByName(block.parentBlock);
        }

        return false;
    };

    const describeCause = (
        projectBlock: TwigBlockStructure,
        nestedName: string | null,
        changedBlockName: string | null,
    ): string => {
        if (projectBlock.callsParentConditionally) {
            return CAUSE_CONDITIONAL;
        }

        if (nestedName === null) {
            return CAUSE_REPLACED;
        }

        if (projectBlock.callsBlockFunction.includes(null)) {
            return CAUSE_BLOCK_FUNCTION;
        }

        return isDeclaredConditionallyInside(nestedName, projectBlock.name)
            ? describeNestedBlockConditional(changedBlockName ?? nestedName)
            : describeReplacedWithoutNestedBlock(changedBlockName ?? nestedName);
    };

    const describeHidingCaller = (
        calledName: string,
        changedBlockName: string,
        visitedNames: string[],
    ): BlockReachVerdict | null => {
        for (const caller of findCoreCallers(calledName)) {
            const projectCaller = projectBlocks.findByName(caller.name);

            if (visitedNames.includes(caller.name)) {
                continue;
            }

            if (projectCaller !== null && resolveCoreContentState(caller.name, calledName) !== REACH_STATES.yes) {
                return hiddenBy(caller.name, describeCause(projectCaller, calledName, changedBlockName));
            }

            if (resolveRenderedState(caller.name, []) !== REACH_STATES.yes) {
                return describeHidingBlock(
                    coreBlocks.findEnclosingChainOfBlock(caller),
                    [...visitedNames, caller.name],
                    changedBlockName,
                );
            }
        }

        return null;
    };

    const describeHidingBlock = (
        chain: TwigBlockStructure[],
        visitedNames: string[],
        changedBlockName: string | null,
    ): BlockReachVerdict => {
        const lastIndex = chain.length - 1;

        for (let index = lastIndex; index >= 0; index--) {
            const projectBlock = projectBlocks.findByName(chain[index].name);
            const nestedName = index < lastIndex ? chain[index + 1].name : null;

            if (
                projectBlock === null ||
                projectBlock.callsParent ||
                (nestedName !== null && projectBlock.callsBlockFunction.includes(nestedName))
            ) {
                continue;
            }

            return hiddenBy(projectBlock.name, describeCause(projectBlock, nestedName, changedBlockName));
        }

        const changedName = changedBlockName ?? chain[0].name;
        const replacedAncestorBlock = findReplacedAncestorBlocks(chain[0].name)[0];

        return (
            describeHidingCaller(chain[0].name, changedName, visitedNames) ??
            (replacedAncestorBlock === undefined
                ? hiddenBy(chain[lastIndex].name, CAUSE_REPLACED)
                : hiddenBy(replacedAncestorBlock.name, describeReplacedAncestorBlock(changedName)))
        );
    };

    if (enclosingChain.length === 0) {
        return reaches();
    }

    const innermostName = enclosingChain[enclosingChain.length - 1].name;
    const state = combineAll([resolveCoreContentState(innermostName, null), resolveRenderedState(innermostName, [])]);

    return state === REACH_STATES.yes ? reaches() : describeHidingBlock(enclosingChain, [], null);
};
