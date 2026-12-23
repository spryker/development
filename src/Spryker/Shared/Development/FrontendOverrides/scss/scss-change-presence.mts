import { CORE_CHANGE_PRESENCE, type CoreChangePresence } from '../analysis/core-change-presence.mts';
import type { ScssDeclarationChange } from './scss-finding-details.mts';
import { readArgumentNames } from './scss-mixin-call.mts';
import {
    ARGUMENTS_PROPERTY,
    INCLUDE_PROPERTY,
    INCLUDE_SELECTOR_PREFIX,
    MIXIN_SELECTOR_PREFIX,
    createStatementKey,
    createValueKey,
    isValueBoundProperty,
    readIncludeName,
    type ScssChange,
    type ScssStatement,
} from './scss-statements.mts';
import { normalizeValueNotation } from './scss-value-notation.mts';

const IMPORT_PROPERTY = '@import';
const FORWARD_PROPERTY = '@forward';
const ANY_SELECTOR_PATH: string[] = [];

interface MixinCallStatement {
    mixinName: string;
    argumentsText: string;
}

interface ProjectStatementIndex {
    doesSet(change: ScssChange): boolean;
    doesPassReplacedArgument(change: ScssChange): boolean;
    doesCallReplacedMixin(change: ScssChange): boolean;
    findValueInPlace(change: ScssChange): string | null;
    hasValueInPlace(change: ScssChange, value: string | null): boolean;
    hasValueAnywhere(property: string, value: string | null): boolean;
}

const findPlacePath = (selectorPath: readonly string[], property: string): string[] => {
    const isMixinSignature = property === ARGUMENTS_PROPERTY && selectorPath.length === 1;

    return selectorPath[0]?.startsWith(MIXIN_SELECTOR_PREFIX) && !isMixinSignature
        ? selectorPath.slice(1)
        : [...selectorPath];
};

const describeProperty = (property: string, value: string | null): string =>
    property === INCLUDE_PROPERTY && value !== null ? `${property} ${readIncludeName(value)}` : property;

const createPlaceKey = (selectorPath: readonly string[], property: string, value: string | null): string =>
    createStatementKey({
        selectorPath: findPlacePath(selectorPath, property),
        property: describeProperty(property, value),
    });

const createComparableKey = (selectorPath: readonly string[], property: string, value: string): string =>
    createValueKey({
        selectorPath: findPlacePath(selectorPath, property),
        property,
        value: normalizeValueNotation(value),
    });

const readMixinCall = (
    { selectorPath, property }: Pick<ScssStatement, 'selectorPath' | 'property'>,
    value: string | null,
): MixinCallStatement | null => {
    const container = selectorPath[selectorPath.length - 1] ?? '';

    if (value === null) {
        return null;
    }

    if (property === INCLUDE_PROPERTY) {
        return { mixinName: readIncludeName(value), argumentsText: value };
    }

    return property === ARGUMENTS_PROPERTY && container.startsWith(INCLUDE_SELECTOR_PREFIX)
        ? { mixinName: container.slice(INCLUDE_SELECTOR_PREFIX.length), argumentsText: value }
        : null;
};

const indexProjectStatements = (statements: readonly ScssStatement[]): ProjectStatementIndex => {
    const valuesByPlace = new Map<string, string>();
    const keysInPlace = new Set(
        statements.map(({ selectorPath, property, value }) => createComparableKey(selectorPath, property, value)),
    );
    const keysAnywhere = new Set(
        statements.map(({ property, value }) => createComparableKey(ANY_SELECTOR_PATH, property, value)),
    );
    const hasValueInPlace = ({ selectorPath, property }: ScssChange, value: string | null): boolean =>
        value !== null && keysInPlace.has(createComparableKey(selectorPath, property, value));

    const calls = statements.flatMap((statement) => readMixinCall(statement, statement.value) ?? []);
    const findValueInPlace = ({ selectorPath, property, oldValue, newValue }: ScssChange): string | null =>
        valuesByPlace.get(createPlaceKey(selectorPath, property, oldValue)) ??
        valuesByPlace.get(createPlaceKey(selectorPath, property, newValue)) ??
        null;

    for (const { selectorPath, property, value } of statements) {
        const placeKey = createPlaceKey(selectorPath, property, value);

        if (!valuesByPlace.has(placeKey)) {
            valuesByPlace.set(placeKey, value);
        }
    }

    return {
        hasValueInPlace,

        findValueInPlace,

        doesPassReplacedArgument: (change) => {
            const oldCall = readMixinCall(change, change.oldValue);
            const keptNames = readArgumentNames(readMixinCall(change, change.newValue)?.argumentsText ?? '');
            const replacedNames = readArgumentNames(oldCall?.argumentsText ?? '').filter(
                (name) => !keptNames.includes(name),
            );

            return calls.some(
                ({ mixinName, argumentsText }) =>
                    mixinName === oldCall?.mixinName &&
                    readArgumentNames(argumentsText).some((name) => replacedNames.includes(name)),
            );
        },

        doesCallReplacedMixin: (change) => {
            const oldName = readMixinCall(change, change.oldValue)?.mixinName;
            const newName = readMixinCall(change, change.newValue)?.mixinName;

            return oldName !== undefined && oldName !== newName && calls.some(({ mixinName }) => mixinName === oldName);
        },

        hasValueAnywhere: (property, value) =>
            value !== null && keysAnywhere.has(createComparableKey(ANY_SELECTOR_PATH, property, value)),

        doesSet: (change) =>
            isValueBoundProperty(change.property)
                ? [change.oldValue, change.newValue].some((value) => hasValueInPlace(change, value))
                : findValueInPlace(change) !== null,
    };
};

const judgeScssChange = (
    change: ScssChange,
    projectIndex: ProjectStatementIndex,
    replacedImports: ReadonlySet<string | null>,
): CoreChangePresence => {
    const holdsNewValue = projectIndex.hasValueInPlace(change, change.newValue);

    if (change.change === 'added') {
        const isUnusedImportReplacement =
            change.property === FORWARD_PROPERTY &&
            replacedImports.has(change.newValue) &&
            !projectIndex.hasValueAnywhere(IMPORT_PROPERTY, change.newValue);

        if (holdsNewValue) {
            return CORE_CHANGE_PRESENCE.held;
        }

        return isUnusedImportReplacement ? CORE_CHANGE_PRESENCE.notApplicable : CORE_CHANGE_PRESENCE.pending;
    }

    if (projectIndex.hasValueInPlace(change, change.oldValue)) {
        return CORE_CHANGE_PRESENCE.pending;
    }

    if (holdsNewValue) {
        return CORE_CHANGE_PRESENCE.held;
    }

    return projectIndex.doesSet(change) ||
        projectIndex.doesPassReplacedArgument(change) ||
        projectIndex.doesCallReplacedMixin(change) ||
        projectIndex.hasValueAnywhere(change.property, change.oldValue)
        ? CORE_CHANGE_PRESENCE.pending
        : CORE_CHANGE_PRESENCE.notApplicable;
};

export const judgeScssChanges = (
    changes: readonly ScssChange[],
    projectStatements: readonly ScssStatement[],
): ScssDeclarationChange[] => {
    const projectIndex = indexProjectStatements(projectStatements);
    const replacedImports = new Set(
        changes
            .filter((change) => change.change === 'removed' && change.property === IMPORT_PROPERTY)
            .map((change) => change.oldValue),
    );

    return changes.map((change) => ({
        ...change,
        projectSetsProperty: projectIndex.doesSet(change),
        projectValue: isValueBoundProperty(change.property) ? null : projectIndex.findValueInPlace(change),
        presence: judgeScssChange(change, projectIndex, replacedImports),
    }));
};
