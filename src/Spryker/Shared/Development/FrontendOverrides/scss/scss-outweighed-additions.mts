import type { Root } from 'postcss';
import { CORE_CHANGE_PRESENCE, type CoreChangePresence } from '../analysis/core-change-presence.mts';
import type { ScssOutweighingRule } from './scss-finding-details.mts';
import { readComponentSelector } from './scss-mixin-call.mts';
import {
    SELECTOR_RELATIONS,
    compareSelectors,
    expandSelectors,
    isAtLeastAsSpecific,
    resolveSelector,
    type ResolvedSelector,
} from './scss-selector.mts';
import {
    ARGUMENTS_PROPERTY,
    INCLUDE_SELECTOR_PREFIX,
    MIXIN_SELECTOR_PREFIX,
    createStatementKey,
    flattenStatements,
    type ScssChange,
    type ScssStatement,
} from './scss-statements.mts';
import { normalizeValueNotation } from './scss-value-notation.mts';

const CONTENT_PROPERTY = '@content';
const IMPORTANT_MARK = '!important';
const CUSTOM_PROPERTY_PREFIX = '--';
const PROPERTIES_OUTSIDE_SHORTHAND: Record<string, readonly string[]> = {
    flex: ['flex-direction', 'flex-wrap', 'flex-flow'],
    border: ['border-radius', 'border-collapse', 'border-spacing'],
};

interface StyledRule {
    selector: ResolvedSelector;
    statement: ScssStatement;
}

interface ProjectInclude {
    mixinName: string;
    componentSelector: string;
}

interface IncludedMixin extends ProjectInclude {
    coreStatements: ScssStatement[];
    contentIndex: number;
    rules: StyledRule[];
}

export interface OutweighedAddition {
    change: ScssChange;
    rule: ScssOutweighingRule;
    presence: CoreChangePresence;
}

const isAtRule = (segment: string): boolean => segment.startsWith('@');

const isDeclaration = (property: string): boolean => !isAtRule(property) && !property.startsWith('$');

const isImportant = (value: string): boolean => value.endsWith(IMPORTANT_MARK);

const doesSetProperty = (projectProperty: string, coreProperty: string): boolean =>
    projectProperty === coreProperty ||
    (!projectProperty.startsWith(CUSTOM_PROPERTY_PREFIX) &&
        coreProperty.startsWith(`${projectProperty}-`) &&
        !(PROPERTIES_OUTSIDE_SHORTHAND[projectProperty] ?? []).includes(coreProperty));

const hasSameValue = (value: string, change: ScssChange): boolean =>
    normalizeValueNotation(value) === normalizeValueNotation(change.newValue!);

const resolveSelectors = (
    selectorPath: readonly string[],
    componentSelector: string,
    parentSelectors: readonly string[] = [],
): ResolvedSelector[] =>
    expandSelectors(selectorPath, componentSelector, parentSelectors).flatMap(
        (selector) => resolveSelector(selector) ?? [],
    );

const findArguments = (statements: readonly ScssStatement[], container: string): string =>
    statements.find(
        ({ selectorPath, property }) =>
            property === ARGUMENTS_PROPERTY && selectorPath.length === 1 && selectorPath[0] === container,
    )?.value ?? '';

const collectIncludes = (
    projectStatements: readonly ScssStatement[],
    coreStatements: readonly ScssStatement[],
): ProjectInclude[] => {
    const containers = new Set(
        projectStatements.flatMap(({ selectorPath: [container] }) =>
            container?.startsWith(INCLUDE_SELECTOR_PREFIX) ? [container] : [],
        ),
    );

    return [...containers].flatMap((container) => {
        const mixinName = container.slice(INCLUDE_SELECTOR_PREFIX.length);
        const componentSelector =
            readComponentSelector(findArguments(projectStatements, container)) ??
            readComponentSelector(findArguments(coreStatements, `${MIXIN_SELECTOR_PREFIX}${mixinName}`));

        return componentSelector === null ? [] : [{ mixinName, componentSelector }];
    });
};

const collectProjectRules = (
    projectStatements: readonly ScssStatement[],
    { mixinName, componentSelector }: ProjectInclude,
    contentPath: readonly string[],
): StyledRule[] => {
    const contentSelectors = expandSelectors(contentPath, componentSelector, []);

    return projectStatements.flatMap((statement) => {
        const [container, ...nestedPath] = statement.selectorPath;

        return container === `${INCLUDE_SELECTOR_PREFIX}${mixinName}` &&
            isDeclaration(statement.property) &&
            !nestedPath.some(isAtRule)
            ? resolveSelectors(nestedPath, componentSelector, contentSelectors).map((selector) => ({
                  selector,
                  statement,
              }))
            : [];
    });
};

const doesWinOver = (rule: StyledRule, other: StyledRule): boolean => {
    const isRuleImportant = isImportant(rule.statement.value);

    return isRuleImportant === isImportant(other.statement.value)
        ? isAtLeastAsSpecific(rule.selector, other.selector)
        : isRuleImportant;
};

const selectWinner = (rules: readonly StyledRule[]): StyledRule | null =>
    rules.reduce<StyledRule | null>(
        (winner, rule) => (winner === null || doesWinOver(rule, winner) ? rule : winner),
        null,
    );

const doesOutweighCoreRule = (
    { selector, statement }: StyledRule,
    coreSelector: ResolvedSelector,
    change: ScssChange,
    isContentAfterChange: boolean,
): boolean => {
    const isProjectImportant = isImportant(statement.value);

    if (isProjectImportant !== isImportant(change.newValue!)) {
        return isProjectImportant;
    }

    return isContentAfterChange
        ? isAtLeastAsSpecific(selector, coreSelector)
        : !isAtLeastAsSpecific(coreSelector, selector);
};

const judgeAddition = (
    change: ScssChange,
    coreSelector: ResolvedSelector,
    { rules, componentSelector }: IncludedMixin,
    isContentAfterChange: boolean,
): OutweighedAddition | null => {
    const strongerRules = rules.filter(
        (rule) =>
            doesSetProperty(rule.statement.property, change.property) &&
            doesOutweighCoreRule(rule, coreSelector, change, isContentAfterChange),
    );
    const outweighingRule = selectWinner(
        strongerRules.filter(
            ({ selector, statement }) =>
                compareSelectors(selector, coreSelector, componentSelector) === SELECTOR_RELATIONS.ignoresState &&
                !hasSameValue(statement.value, change),
        ),
    );

    if (outweighingRule === null) {
        return null;
    }

    const winner = selectWinner(
        strongerRules.filter(
            (rule) =>
                rule === outweighingRule ||
                compareSelectors(coreSelector, rule.selector, componentSelector) !== SELECTOR_RELATIONS.unrelated,
        ),
    )!;
    const { selectorPath, property, value, line } = outweighingRule.statement;
    const addition = { change, rule: { selector: selectorPath.slice(1).join(' > '), property, value, line } };

    if (winner === outweighingRule) {
        return { ...addition, presence: CORE_CHANGE_PRESENCE.pending };
    }

    return hasSameValue(winner.statement.value, change) ? { ...addition, presence: CORE_CHANGE_PRESENCE.held } : null;
};

const judgeChange = (change: ScssChange, mixin: IncludedMixin): OutweighedAddition[] => {
    const [container, ...nestedPath] = change.selectorPath;

    if (
        change.change !== 'added' ||
        container !== `${MIXIN_SELECTOR_PREFIX}${mixin.mixinName}` ||
        !isDeclaration(change.property) ||
        nestedPath.some(isAtRule)
    ) {
        return [];
    }

    const changeIndex = mixin.coreStatements.findIndex(
        (statement) =>
            createStatementKey(statement) === createStatementKey(change) && statement.value === change.newValue,
    );
    const additions = resolveSelectors(nestedPath, mixin.componentSelector).flatMap(
        (coreSelector) => judgeAddition(change, coreSelector, mixin, mixin.contentIndex > changeIndex) ?? [],
    );
    const addition =
        additions.find(({ presence }) => presence === CORE_CHANGE_PRESENCE.pending) ?? additions.at(0) ?? null;

    return addition === null ? [] : [addition];
};

export const findOutweighedAdditions = (
    changes: readonly ScssChange[],
    newCore: Root,
    project: Root,
): OutweighedAddition[] => {
    const coreStatements = flattenStatements(newCore, new Set());
    const projectStatements = flattenStatements(project, new Set());

    return collectIncludes(projectStatements, coreStatements).flatMap((include) => {
        const contentIndex = coreStatements.findIndex(
            ({ selectorPath, property }) =>
                property === CONTENT_PROPERTY && selectorPath[0] === `${MIXIN_SELECTOR_PREFIX}${include.mixinName}`,
        );
        const contentPath = coreStatements[contentIndex]?.selectorPath.slice(1) ?? [];

        if (contentIndex === -1 || contentPath.some(isAtRule)) {
            return [];
        }

        const rules = collectProjectRules(projectStatements, include, contentPath);

        return changes.flatMap((change) => judgeChange(change, { ...include, coreStatements, contentIndex, rules }));
    });
};
