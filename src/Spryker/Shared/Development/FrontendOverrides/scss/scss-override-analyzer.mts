import type { ChildNode, Root } from 'postcss';
import { identifyScssChanges } from '../analysis/change-identity.mts';
import { CORE_CHANGE_PRESENCE, combinePresences, type CoreChangePresence } from '../analysis/core-change-presence.mts';
import type { DiffHunk } from '../analysis/core-differ.mts';
import type { ClassifiedHunk } from '../analysis/override-finding.mts';
import { OVERRIDE_STATUS } from '../analysis/override-status.mts';
import { judgeScssChanges } from './scss-change-presence.mts';
import type { ScssFindingDetails } from './scss-finding-details.mts';
import { findOutweighedAdditions, type OutweighedAddition } from './scss-outweighed-additions.mts';
import type { ScssChange, ScssStatement, ScssStatementChange } from './scss-statements.mts';
import { SCSS_PLACEMENTS, placeScssOverride, type ScssPlacement } from './scss-placement.mts';
import { parseScss } from './scss-source.mts';
import {
    collectBuiltinModules,
    collectCommentTexts,
    collectMixinNames,
    collectOwnModules,
    collectTopLevelIncludeNames,
    diffStatements,
    findBaseHookGuards,
    findTopLevelIncludesOf,
    flattenStatements,
    haveSameStatementOrder,
} from './scss-statements.mts';
import {
    SCSS_SYNTAX_KINDS,
    SCSS_SYNTAX_KIND_ORDER,
    describeSyntaxOnlyReason,
    type ScssSyntaxKind,
} from './scss-syntax-kinds.mts';
import { normalizeMapGetCalls, normalizeValueNotation } from './scss-value-notation.mts';

const NO_IGNORED_NODES: ReadonlySet<ChildNode> = new Set();
const MODULE_USE_PROPERTY = '@use';

interface ScssOverrideInput {
    projectPath: string;
    corePath: string;
    projectSource: string;
    oldCoreSource: string;
    newCoreSource: string;
    hunks: DiffHunk[];
}

type ScssStatus =
    | typeof OVERRIDE_STATUS.needsPort
    | typeof OVERRIDE_STATUS.arrives
    | typeof OVERRIDE_STATUS.baseHookAdded
    | typeof OVERRIDE_STATUS.syntaxOnly;

interface ScssAnalysis {
    status: ScssStatus;
    hunks: ClassifiedHunk[];
    reason: string | null;
    details: ScssFindingDetails;
    judgePresence: ((projectSource: string) => CoreChangePresence) | null;
}

const identity = (value: string): string => value;

const markHunks = (hunks: DiffHunk[], reachesProject: boolean): ClassifiedHunk[] =>
    hunks.map((hunk) => ({ hunk, coreBlockNames: [], replacingBlockNames: [], reachesProject }));

const analyzeUnparsable = (input: ScssOverrideInput, label: string, firstError: string): ScssAnalysis => ({
    status: OVERRIDE_STATUS.needsPort,
    hunks: markHunks(input.hunks, false),
    reason:
        `The SCSS file ${label} cannot be parsed (${firstError}), so its mixins cannot be compared. ` +
        `Treated as needs-port. Fix the syntax of the file and run the report again, or compare the core diff by hand.`,
    details: {
        placement: SCSS_PLACEMENTS.unplaceable,
        declarationChanges: [],
        syntaxKinds: [],
        baseHooks: [],
    },
    judgePresence: null,
});

const REORDER_NOTE =
    ' The core file also reorders its statements without changing a value, which can change the cascade. Run with -v to compare the core diff.';

const describeReason = (reason: string | null, isReordered: boolean): string | null =>
    isReordered ? `${reason ?? ''}${REORDER_NOTE}`.trim() : reason;

const areDifferent = (left: readonly string[], right: readonly string[]): boolean =>
    JSON.stringify(left) !== JSON.stringify(right);

const collectProjectStatements = (project: Root): ScssStatement[] => [
    ...[...collectOwnModules(project)].map((module) => ({
        selectorPath: [],
        property: MODULE_USE_PROPERTY,
        value: module,
        line: null,
    })),
    ...flattenStatements(project, NO_IGNORED_NODES),
];

const createPresenceJudge =
    (changes: readonly ScssChange[], placement: ScssPlacement) =>
    (projectSource: string): CoreChangePresence => {
        const project = parseScss(projectSource);

        if (project.root === null) {
            return CORE_CHANGE_PRESENCE.pending;
        }

        const presence = combinePresences(
            judgeScssChanges(changes, collectProjectStatements(project.root)).map((change) => change.presence),
        );

        return presence === CORE_CHANGE_PRESENCE.notApplicable && placement === SCSS_PLACEMENTS.unplaceable
            ? CORE_CHANGE_PRESENCE.pending
            : presence;
    };

const createOutweighedPresenceJudge =
    (changes: readonly ScssChange[], newCore: Root) =>
    (projectSource: string): CoreChangePresence => {
        const project = parseScss(projectSource);

        return project.root === null
            ? CORE_CHANGE_PRESENCE.pending
            : combinePresences(findOutweighedAdditions(changes, newCore, project.root).map(({ presence }) => presence));
    };

const describeOutweighingRule = ({ rule }: OutweighedAddition): string =>
    `Your rule "${rule.selector}"${rule.line === null ? '' : ` (line ${rule.line})`} sets "${rule.property}" and wins ` +
    `over the new core rule, so the new core style does not show.`;

const describeOutweighingRules = (additions: readonly OutweighedAddition[]): string =>
    [
        ...new Set(
            additions.filter(({ presence }) => presence === CORE_CHANGE_PRESENCE.pending).map(describeOutweighingRule),
        ),
    ].join(' ');

const describeModuleChange = (change: 'added' | 'removed', module: string): ScssStatementChange => ({
    selectorPath: [],
    property: MODULE_USE_PROPERTY,
    change,
    oldValue: change === 'removed' ? module : null,
    newValue: change === 'added' ? module : null,
});

const findSelfIncludesTheProjectOwns = (core: Root, project: Root): ChildNode[] => {
    const projectIncludeNames = collectTopLevelIncludeNames(project);
    const ownedNames = new Set([...collectMixinNames(core)].filter((name) => projectIncludeNames.has(name)));

    return findTopLevelIncludesOf(core, ownedNames);
};

const analyzeCoreChange = (corePath: string, oldCore: Root, newCore: Root, project: Root) => {
    const oldGuardNames = new Set(findBaseHookGuards(oldCore).values());
    const addedGuards = [...findBaseHookGuards(newCore)].filter(([, hookName]) => !oldGuardNames.has(hookName));
    const oldStatements = flattenStatements(oldCore, new Set(findSelfIncludesTheProjectOwns(oldCore, project)));
    const newStatements = flattenStatements(
        newCore,
        new Set([...addedGuards.map(([node]) => node), ...findSelfIncludesTheProjectOwns(newCore, project)]),
    );
    const rawChanges = diffStatements(oldStatements, newStatements, identity);
    const oldModules = collectOwnModules(oldCore);
    const newModules = collectOwnModules(newCore);
    const removedModules = [...oldModules].filter((module) => !newModules.has(module)).sort();
    const addedModules = [...newModules].filter((module) => !oldModules.has(module)).sort();
    const moduleChanges: ScssStatementChange[] =
        removedModules.length === 0
            ? []
            : [
                  ...removedModules.map((module) => describeModuleChange('removed', module)),
                  ...addedModules.map((module) => describeModuleChange('added', module)),
              ];
    const mapGetNeutralChanges = diffStatements(oldStatements, newStatements, normalizeMapGetCalls);
    const valueChanges = diffStatements(oldStatements, newStatements, normalizeValueNotation);
    const changes = identifyScssChanges(corePath, [...moduleChanges, ...valueChanges]);
    const kinds = new Set<ScssSyntaxKind>();

    if (areDifferent([...collectBuiltinModules(oldCore)].sort(), [...collectBuiltinModules(newCore)].sort())) {
        kinds.add(SCSS_SYNTAX_KINDS.builtinModuleUse);
    }

    if (removedModules.length === 0 && addedModules.length > 0) {
        kinds.add(SCSS_SYNTAX_KINDS.moduleUse);
    }

    if (rawChanges.length > mapGetNeutralChanges.length) {
        kinds.add(SCSS_SYNTAX_KINDS.mapGetFunction);
    }

    if (mapGetNeutralChanges.length > valueChanges.length) {
        kinds.add(SCSS_SYNTAX_KINDS.valueNotation);
    }

    if (areDifferent(collectCommentTexts(oldCore), collectCommentTexts(newCore))) {
        kinds.add(SCSS_SYNTAX_KINDS.comments);
    }

    return {
        changes,
        isReordered:
            changes.length === 0 && !haveSameStatementOrder(oldStatements, newStatements, normalizeValueNotation),
        kinds,
        baseHooks: [...new Set(addedGuards.map(([, hookName]) => hookName))],
    };
};

const analyzeIncludedMixin = (
    input: ScssOverrideInput,
    changes: readonly ScssChange[],
    newCore: Root,
    project: Root,
    details: ScssFindingDetails,
): ScssAnalysis => {
    const additions = findOutweighedAdditions(changes, newCore, project);

    if (additions.length === 0) {
        return {
            status: OVERRIDE_STATUS.arrives,
            hunks: markHunks(input.hunks, true),
            reason: null,
            details,
            judgePresence: null,
        };
    }

    return {
        status: OVERRIDE_STATUS.needsPort,
        hunks: markHunks(input.hunks, false),
        reason: describeOutweighingRules(additions),
        details: {
            ...details,
            declarationChanges: additions.map(({ change, rule, presence }) => ({
                ...change,
                projectSetsProperty: false,
                projectValue: null,
                outweighedBy: rule,
                presence,
            })),
        },
        judgePresence: createOutweighedPresenceJudge(changes, newCore),
    };
};

export const analyzeScssOverride = (input: ScssOverrideInput): ScssAnalysis => {
    const project = parseScss(input.projectSource);
    const oldCore = parseScss(input.oldCoreSource);
    const newCore = parseScss(input.newCoreSource);

    if (project.root === null) {
        return analyzeUnparsable(input, input.projectPath, project.firstError);
    }

    if (oldCore.root === null) {
        return analyzeUnparsable(input, `${input.corePath} (old)`, oldCore.firstError);
    }

    if (newCore.root === null) {
        return analyzeUnparsable(input, `${input.corePath} (new)`, newCore.firstError);
    }

    const { placement, reason } = placeScssOverride(project.root, oldCore.root, newCore.root);
    const { changes, isReordered, kinds, baseHooks } = analyzeCoreChange(
        input.corePath,
        oldCore.root,
        newCore.root,
        project.root,
    );
    const isCoreBehaviourUnchanged = changes.length === 0 && !isReordered;
    const isSyntaxOnly = isCoreBehaviourUnchanged && baseHooks.length === 0;

    if (isSyntaxOnly && kinds.size === 0) {
        kinds.add(SCSS_SYNTAX_KINDS.whitespace);
    }

    const syntaxKinds = SCSS_SYNTAX_KIND_ORDER.filter((kind) => kinds.has(kind));
    const details: ScssFindingDetails = {
        placement,
        declarationChanges: judgeScssChanges(changes, collectProjectStatements(project.root)),
        syntaxKinds,
        baseHooks,
    };

    if (isSyntaxOnly) {
        return {
            status: OVERRIDE_STATUS.syntaxOnly,
            hunks: markHunks(input.hunks, true),
            reason: describeSyntaxOnlyReason(syntaxKinds),
            details,
            judgePresence: null,
        };
    }

    if (placement === SCSS_PLACEMENTS.includesAndAppends) {
        return analyzeIncludedMixin(input, changes, newCore.root, project.root, details);
    }

    return {
        status: isCoreBehaviourUnchanged ? OVERRIDE_STATUS.baseHookAdded : OVERRIDE_STATUS.needsPort,
        hunks: markHunks(input.hunks, false),
        reason: isCoreBehaviourUnchanged ? null : describeReason(reason, isReordered),
        details,
        judgePresence: changes.length === 0 ? null : createPresenceJudge(changes, placement),
    };
};
