import type { AtRule, ChildNode, Container, Root } from 'postcss';

export const ARGUMENTS_PROPERTY = '@arguments';
export const INCLUDE_PROPERTY = '@include';
export const MIXIN_SELECTOR_PREFIX = '@mixin ';
export const INCLUDE_SELECTOR_PREFIX = '@include ';
const EMPTY_BLOCK_PROPERTY = '{}';
const BASE_HOOK_SUFFIX = '-base-hook';

const WHITESPACE_PATTERN = /\s+/g;
const MIXIN_NAME_PATTERN = /^[A-Za-z0-9_-]+/;
const INCLUDE_NAME_PATTERN = /^[A-Za-z0-9_.-]+/;
const BUILTIN_MODULE_PATTERN = /^['"]sass:[a-z-]+['"]$/;
const BASE_HOOK_CONDITION_PATTERN = /^meta\.mixin-exists\(\s*([A-Za-z0-9_-]+)\s*\)$/;
const PATH_SEPARATOR = '\u0000';
const PROPERTY_SEPARATOR = '\u0001';

export const omitMixinSelectors = (selectorPath: readonly string[]): string[] =>
    selectorPath.filter((selector) => !selector.startsWith(MIXIN_SELECTOR_PREFIX));

export interface ScssStatement {
    selectorPath: string[];
    property: string;
    value: string;
    line: number | null;
}

export interface ScssContainer {
    selectorPath: string[];
    line: number | null;
}

export interface ScssStatementChange {
    selectorPath: string[];
    property: string;
    change: 'added' | 'changed' | 'removed';
    oldValue: string | null;
    newValue: string | null;
}

export interface ScssChange extends ScssStatementChange {
    id: string;
}

const squash = (text: string): string => text.replace(WHITESPACE_PATTERN, ' ').trim();

export const readMixinName = (atRuleParameters: string): string =>
    MIXIN_NAME_PATTERN.exec(atRuleParameters.trim())?.[0] ?? atRuleParameters.trim();

export const readIncludeName = (atRuleParameters: string): string =>
    INCLUDE_NAME_PATTERN.exec(atRuleParameters.trim())?.[0] ?? atRuleParameters.trim();

export const createStatementKey = (statement: Pick<ScssStatement, 'selectorPath' | 'property'>): string =>
    `${statement.selectorPath.join(PATH_SEPARATOR)}${PROPERTY_SEPARATOR}${statement.property}`;

export const createValueKey = (statement: Pick<ScssStatement, 'selectorPath' | 'property' | 'value'>): string =>
    `${createStatementKey(statement)}${PROPERTY_SEPARATOR}${statement.value}`;

export const isValueBoundProperty = (property: string): boolean =>
    (property.startsWith('@') && property !== ARGUMENTS_PROPERTY && property !== INCLUDE_PROPERTY) ||
    property === EMPTY_BLOCK_PROPERTY;

const findFirstLine = (node: ChildNode): number | null => node.source?.start?.line ?? null;

const isModuleUse = (node: ChildNode): node is AtRule => node.type === 'atrule' && node.name === 'use';

const isBuiltinModuleUse = (node: ChildNode): node is AtRule =>
    isModuleUse(node) && BUILTIN_MODULE_PATTERN.test(node.params.trim());

export const findBaseHookGuards = (root: Root): Map<AtRule, string> => {
    const guards = new Map<AtRule, string>();

    const visit = (container: Container, enclosingMixin: string | null): void => {
        for (const node of container.nodes ?? []) {
            if (node.type !== 'atrule') {
                if (node.type === 'rule') {
                    visit(node, enclosingMixin);
                }

                continue;
            }

            if (node.name === 'if' && enclosingMixin !== null) {
                const hookName = BASE_HOOK_CONDITION_PATTERN.exec(node.params.trim())?.[1];
                const children = (node.nodes ?? []).filter((child) => child.type !== 'comment');
                const [onlyChild] = children;

                if (
                    hookName === `${enclosingMixin}${BASE_HOOK_SUFFIX}` &&
                    children.length === 1 &&
                    onlyChild.type === 'atrule' &&
                    onlyChild.name === 'include' &&
                    onlyChild.nodes === undefined &&
                    readIncludeName(onlyChild.params) === hookName
                ) {
                    guards.set(node, hookName);
                }
            }

            visit(node, node.name === 'mixin' ? readMixinName(node.params) : enclosingMixin);
        }
    };

    visit(root, null);

    return guards;
};

export const collectBuiltinModules = (root: Root): Set<string> =>
    new Set(root.nodes.filter(isBuiltinModuleUse).map((node) => squash(node.params)));

export const collectOwnModules = (root: Root): Set<string> =>
    new Set(
        root.nodes
            .filter((node) => isModuleUse(node) && !isBuiltinModuleUse(node))
            .map((node) => squash((node as AtRule).params)),
    );

export const collectTopLevelIncludeNames = (root: Root): Set<string> =>
    new Set(
        root.nodes.flatMap((node) =>
            node.type === 'atrule' && node.name === 'include' ? [readIncludeName(node.params)] : [],
        ),
    );

export const collectMixinNames = (root: Root): Set<string> => {
    const names = new Set<string>();

    root.walkAtRules('mixin', (node) => {
        names.add(readMixinName(node.params));
    });

    return names;
};

export const findTopLevelIncludesOf = (root: Root, names: ReadonlySet<string>): ChildNode[] =>
    root.nodes.filter(
        (node) =>
            node.type === 'atrule' &&
            node.name === 'include' &&
            node.nodes === undefined &&
            names.has(readIncludeName(node.params)),
    );

export const collectCommentTexts = (root: Root): string[] => {
    const texts: string[] = [];

    root.walkComments((comment) => {
        texts.push(squash(comment.text));
    });

    return texts;
};

const describeContainerAtRule = (node: AtRule): { segment: string; argumentsText: string | null } => {
    if (node.name !== 'mixin' && node.name !== 'include') {
        return { segment: squash(`@${node.name} ${node.params}`), argumentsText: null };
    }

    const name = node.name === 'mixin' ? readMixinName(node.params) : readIncludeName(node.params);
    const argumentsText = squash(node.params.trim().slice(name.length));

    return { segment: `@${node.name} ${name}`, argumentsText: argumentsText === '' ? null : argumentsText };
};

export const flattenStatements = (root: Root, ignoredNodes: ReadonlySet<ChildNode>): ScssStatement[] => {
    const statements: ScssStatement[] = [];

    const visit = (container: Container, selectorPath: string[]): void => {
        let isEmpty = true;

        for (const node of container.nodes ?? []) {
            if (node.type === 'comment' || ignoredNodes.has(node) || (container === root && isModuleUse(node))) {
                continue;
            }

            isEmpty = false;

            if (node.type === 'decl') {
                statements.push({
                    selectorPath,
                    property: node.prop,
                    value: `${squash(node.value)}${node.important ? ' !important' : ''}`,
                    line: findFirstLine(node),
                });
            } else if (node.type === 'rule') {
                visit(node, [...selectorPath, squash(node.selector)]);
            } else if (node.type === 'atrule' && node.nodes === undefined) {
                statements.push({
                    selectorPath,
                    property: `@${node.name}`,
                    value: squash(node.params),
                    line: findFirstLine(node),
                });
            } else if (node.type === 'atrule') {
                const { segment, argumentsText } = describeContainerAtRule(node);

                if (argumentsText !== null) {
                    statements.push({
                        selectorPath: [...selectorPath, segment],
                        property: ARGUMENTS_PROPERTY,
                        value: argumentsText,
                        line: findFirstLine(node),
                    });
                }

                visit(node, [...selectorPath, segment]);
            }
        }

        if (isEmpty && container !== root) {
            statements.push({
                selectorPath,
                property: EMPTY_BLOCK_PROPERTY,
                value: '',
                line: findFirstLine(container as ChildNode),
            });
        }
    };

    visit(root, []);

    return statements;
};

export const collectContainers = (root: Root): ScssContainer[] => {
    const containers: ScssContainer[] = [];

    const visit = (container: Container, selectorPath: string[]): void => {
        for (const node of container.nodes ?? []) {
            if (node.type === 'rule' || (node.type === 'atrule' && node.nodes !== undefined)) {
                const segment = node.type === 'rule' ? squash(node.selector) : describeContainerAtRule(node).segment;
                const nestedPath = [...selectorPath, segment];

                containers.push({ selectorPath: nestedPath, line: findFirstLine(node) });
                visit(node, nestedPath);
            }
        }
    };

    visit(root, []);

    return containers;
};

const groupByKey = (statements: readonly ScssStatement[]): Map<string, ScssStatement[]> => {
    const groups = new Map<string, ScssStatement[]>();

    for (const statement of statements) {
        const key = createStatementKey(statement);

        groups.set(key, [...(groups.get(key) ?? []), statement]);
    }

    return groups;
};

export const haveSameStatementOrder = (
    oldStatements: readonly ScssStatement[],
    newStatements: readonly ScssStatement[],
    comparableValue: (value: string) => string,
): boolean => {
    const describe = (statement: ScssStatement): string =>
        createValueKey({ ...statement, value: comparableValue(statement.value) });

    return JSON.stringify(oldStatements.map(describe)) === JSON.stringify(newStatements.map(describe));
};

export const diffStatements = (
    oldStatements: readonly ScssStatement[],
    newStatements: readonly ScssStatement[],
    comparableValue: (value: string) => string,
): ScssStatementChange[] => {
    const oldGroups = groupByKey(oldStatements);
    const newGroups = groupByKey(newStatements);
    const changes: ScssStatementChange[] = [];

    for (const key of new Set([...oldGroups.keys(), ...newGroups.keys()])) {
        const oldGroup = oldGroups.get(key) ?? [];
        const newGroup = newGroups.get(key) ?? [];

        for (let index = 0; index < Math.max(oldGroup.length, newGroup.length); index++) {
            const oldStatement = oldGroup.at(index);
            const newStatement = newGroup.at(index);
            const { selectorPath, property } = (oldStatement ?? newStatement)!;

            if (oldStatement !== undefined && newStatement !== undefined) {
                if (comparableValue(oldStatement.value) !== comparableValue(newStatement.value)) {
                    changes.push({
                        selectorPath,
                        property,
                        change: 'changed',
                        oldValue: oldStatement.value,
                        newValue: newStatement.value,
                    });
                }
            } else {
                changes.push({
                    selectorPath,
                    property,
                    change: newStatement === undefined ? 'removed' : 'added',
                    oldValue: oldStatement?.value ?? null,
                    newValue: newStatement?.value ?? null,
                });
            }
        }
    }

    return changes;
};
