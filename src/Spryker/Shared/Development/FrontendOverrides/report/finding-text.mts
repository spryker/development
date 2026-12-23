import { CORE_CHANGE_PRESENCE } from '../analysis/core-change-presence.mts';
import type { ClassifiedHunk, OverrideFinding, ReplacedVariable } from '../analysis/override-finding.mts';
import { OVERRIDE_FORMS, isTypeScriptForm, type OverrideForm } from '../analysis/override-status.mts';
import {
    REVIEW_DECISION_KINDS,
    type AppliedReviewDecision,
    type ReviewDecisionKind,
} from '../analysis/review-decisions.mts';
import { REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import type { ScssDeclarationChange } from '../scss/scss-finding-details.mts';
import { SCSS_PLACEMENTS } from '../scss/scss-placement.mts';
import { collectReplacedVariables } from '../twig/twig-variable-override.mts';
import { REGISTRATION_FILE_NAME } from '../typescript/typescript-override-form.mts';
import { KIND_LABELS } from './terminal-layout.mts';

const TRUNCATION_MARK = '...';
const MINIMUM_GROUPED_FILE_COUNT = 3;
const MODULE_PATH_PATTERN = /^src\/[^/]+\/[^/]+\/([^/]+)\//;
const DECISION_COUNT_LABELS: ReadonlyArray<[ReviewDecisionKind, string]> = [
    [REVIEW_DECISION_KINDS.ported, 'ported in your own way'],
    [REVIEW_DECISION_KINDS.alreadyThere, 'already there'],
    [REVIEW_DECISION_KINDS.leftOut, 'left out'],
];

interface DecisionGroup {
    decision: AppliedReviewDecision;
    count: number;
}

export const groupSameDecisions = (decisions: readonly AppliedReviewDecision[]): DecisionGroup[] => {
    const groups = new Map<string, DecisionGroup>();

    for (const decision of decisions) {
        const key = `${decision.decision}\n${decision.note}`;
        const group = groups.get(key);

        if (group === undefined) {
            groups.set(key, { decision, count: 1 });
        } else {
            group.count++;
        }
    }

    return [...groups.values()];
};

export const describeKind = (kind: OverrideForm): string => {
    if (isTypeScriptForm(kind)) {
        return KIND_LABELS.typeScript;
    }

    return kind === OVERRIDE_FORMS.scss ? KIND_LABELS.scss : KIND_LABELS.twig;
};

const describeFormPriority = (kind: OverrideForm): number => {
    if (isTypeScriptForm(kind)) {
        return 0;
    }

    return kind === OVERRIDE_FORMS.scss ? 2 : 1;
};

export const compareByPriority = (left: OverrideFinding, right: OverrideFinding): number =>
    describeFormPriority(left.kind) - describeFormPriority(right.kind) ||
    (left.projectPath < right.projectPath ? -1 : left.projectPath > right.projectPath ? 1 : 0);

export const pluralize = (count: number, singular: string, plural: string): string => (count === 1 ? singular : plural);

export const readModuleName = (projectPath: string): string => MODULE_PATH_PATTERN.exec(projectPath)?.[1] ?? '';

export const readFileName = (path: string): string => path.slice(path.lastIndexOf('/') + 1);

const findShortestPathEnd = (path: string, isAmbiguous: (pathEnd: string) => boolean): string => {
    const segments = path.split('/');

    for (let count = 1; count < segments.length; count++) {
        const pathEnd = segments.slice(-count).join('/');

        if (!isAmbiguous(pathEnd)) {
            return pathEnd;
        }
    }

    return path;
};

export const describeFileInModule = (finding: OverrideFinding, listedFindings: readonly OverrideFinding[]): string => {
    const module = readModuleName(finding.projectPath);
    const otherPaths = listedFindings
        .map(({ projectPath }) => projectPath)
        .filter((path) => path !== finding.projectPath && readModuleName(path) === module);

    return findShortestPathEnd(finding.projectPath, (pathEnd) =>
        otherPaths.some((path) => path.endsWith(`/${pathEnd}`)),
    );
};

export const findFilterFor = (finding: OverrideFinding, findings: readonly OverrideFinding[]): string =>
    findShortestPathEnd(finding.projectPath, (pathEnd) =>
        findings.some(({ projectPath }) => projectPath !== finding.projectPath && projectPath.includes(pathEnd)),
    );

export const truncate = (text: string, width: number): string =>
    text.length <= width ? text : `${text.slice(0, width - TRUNCATION_MARK.length)}${TRUNCATION_MARK}`;

export const describePackage = (finding: OverrideFinding): string =>
    finding.previousPackageName === null
        ? `${finding.packageName} ${finding.versionFrom ?? ''} -> ${finding.versionTo ?? ''}`
        : `${finding.previousPackageName} ${finding.versionFrom ?? ''} -> ${finding.packageName} ${finding.versionTo ?? ''}`;

export const describeRemovedCoreFile = (finding: OverrideFinding): string =>
    `The core file ${finding.corePath} no longer exists in ${finding.packageName} ${finding.versionTo ?? ''}. ` +
    `The project override stays; check whether the template moved to another module.`;

const describeMergeOutcome = (finding: OverrideFinding): string => {
    if (finding.mergesCleanly === true) {
        return ' A three-way merge applies it without conflicts.';
    }

    return finding.mergesCleanly === false ? ' It conflicts with your edits, so merge it by hand.' : '';
};

const isUnplaceableScss = (finding: OverrideFinding): boolean =>
    finding.scss?.placement === SCSS_PLACEMENTS.unplaceable;

const indexByChange = (decisions: readonly AppliedReviewDecision[] = []): Map<string, AppliedReviewDecision> =>
    new Map(decisions.map((decision) => [decision.change, decision]));

export const findScssDecision = (
    finding: OverrideFinding,
    change: ScssDeclarationChange,
): AppliedReviewDecision | undefined => indexByChange(finding.reviewDecisions).get(change.id);

export const findHunkDecision = (finding: OverrideFinding, hunk: ClassifiedHunk): AppliedReviewDecision | undefined =>
    indexByChange(finding.reviewDecisions).get(hunk.hunk.id);

export const findOutdatedScssDecision = (
    finding: OverrideFinding,
    change: ScssDeclarationChange,
): AppliedReviewDecision | undefined => indexByChange(finding.outdatedDecisions).get(change.id);

export const findOutdatedHunkDecision = (
    finding: OverrideFinding,
    hunk: ClassifiedHunk,
): AppliedReviewDecision | undefined => indexByChange(finding.outdatedDecisions).get(hunk.hunk.id);

export const findPendingScssChanges = (finding: OverrideFinding): ScssDeclarationChange[] => {
    const changes = finding.scss?.declarationChanges ?? [];
    const pendingChanges = changes.filter(
        (change) => change.presence === CORE_CHANGE_PRESENCE.pending && findScssDecision(finding, change) === undefined,
    );

    return pendingChanges.length === 0 ? changes : pendingChanges;
};

export const isSettledHunk = (hunk: ClassifiedHunk): boolean =>
    hunk.presence === CORE_CHANGE_PRESENCE.held || hunk.presence === CORE_CHANGE_PRESENCE.notApplicable;

export const describeHiddenChanges = (count: number, singular: string, plural: string): string =>
    count === 1
        ? `(1 more ${singular} is already in your file or concerns code it does not have; run with -v to see it)`
        : `(${count} more ${plural} are already in your file or concern code it does not have; run with -v to see them)`;

export const describeDecidedChanges = (count: number, singular: string, plural: string): string =>
    count === 1
        ? `(1 more ${singular} is decided in ${REVIEW_DECISIONS_PATH}; run with -v to see it)`
        : `(${count} more ${plural} are decided in ${REVIEW_DECISIONS_PATH}; run with -v to see them)`;

export const describeDecisionCounts = (decisions: readonly AppliedReviewDecision[]): string =>
    DECISION_COUNT_LABELS.flatMap(([kind, label]) => {
        const count = decisions.filter((decision) => decision.decision === kind).length;

        return count === 0 ? [] : [`${count} ${label}`];
    }).join(', ');

export const describeOutdatedDecisions = (count: number, projectFileHash: string): string =>
    `${count} ${pluralize(count, 'decision', 'decisions')} in ${REVIEW_DECISIONS_PATH} ${pluralize(count, 'was', 'were')} ` +
    `made for an earlier version of this file. Check ${pluralize(count, 'it', 'them')} against the file as it is now. ` +
    `If ${pluralize(count, 'it still holds', 'they still hold')}, set ${pluralize(count, 'its', 'their')} "projectFileHash" to "${projectFileHash}".`;

const describeBlockWithLine = (finding: OverrideFinding, block: string): string => {
    const line = finding.blockLines?.[block];

    return line === undefined ? `"${block}"` : `"${block}" (line ${line})`;
};

const findFirstProjectLine = (finding: OverrideFinding): number | null => {
    if (finding.kind === OVERRIDE_FORMS.extends) {
        const lines = [
            ...finding.blocks.flatMap((block) => finding.blockLines?.[block] ?? []),
            ...findPendingVariables(finding).map(({ line }) => line),
        ];

        return lines.length === 0 ? null : Math.min(...lines);
    }

    const scssLines = findPendingScssChanges(finding).flatMap((change) =>
        change.projectLine === undefined || change.projectLine === null ? [] : [change.projectLine],
    );

    return scssLines.length === 0 ? null : Math.min(...scssLines);
};

const findPendingVariables = (finding: OverrideFinding): ReplacedVariable[] =>
    collectReplacedVariables(
        finding.hunks.filter(
            (hunk) => !hunk.reachesProject && !isSettledHunk(hunk) && findHunkDecision(finding, hunk) === undefined,
        ),
    );

const isOutweighedScss = (finding: OverrideFinding): boolean =>
    finding.scss?.placement === SCSS_PLACEMENTS.includesAndAppends;

const describeReplacedBlocks = (finding: OverrideFinding): string[] => {
    const { blocks } = finding;

    return blocks.length === 0
        ? []
        : [
              `Your template replaces ${pluralize(blocks.length, 'the block', 'the blocks')} ` +
                  `${blocks.map((block) => describeBlockWithLine(finding, block)).join(', ')} without parent(), ` +
                  `so the core lines below do not reach ${pluralize(blocks.length, 'it', 'them')}. Copy them into ` +
                  `your version of ${pluralize(blocks.length, 'that block', 'those blocks')}.`,
          ];
};

const describePendingVariables = (finding: OverrideFinding): string[] => {
    const variables = findPendingVariables(finding);

    return variables.length === 0
        ? []
        : [
              `Your template sets ${pluralize(variables.length, 'the variable', 'the variables')} ` +
                  `${variables.map(({ name, line }) => `"${name}" (line ${line})`).join(', ')} again, ` +
                  `so the new core value is not used. Bring the core change below into your value.`,
          ];
};

export const describeProjectEdits = (finding: OverrideFinding): string =>
    finding.projectFileChanged ? 'you changed this file after the update' : 'none after the update';

export const describeProjectFile = (finding: OverrideFinding): string => {
    const line = findFirstProjectLine(finding);

    return line === null ? finding.projectPath : `${finding.projectPath}:${line}`;
};

export const describeAction = (finding: OverrideFinding): string => {
    const { members } = finding;

    switch (finding.kind) {
        case OVERRIDE_FORMS.extends:
            return (
                [...describeReplacedBlocks(finding), ...describePendingVariables(finding)].join(' ') ||
                'Bring the core diff below into your template.'
            );
        case OVERRIDE_FORMS.tsSubclass:
            return members.length === 0
                ? 'Bring the core diff below into your class.'
                : `Your class overrides ${members.map((member) => `"${member}"`).join(', ')} without calling super, ` +
                      `so the core change below does not reach ${pluralize(members.length, 'it', 'them')}. Copy it ` +
                      `into your ${pluralize(members.length, 'member', 'members')}.`;
        case OVERRIDE_FORMS.scss:
            if (isOutweighedScss(finding)) {
                return (
                    'A rule of yours wins over the new core styles below. Add them after that rule, ' +
                    'with a selector that is at least as specific.'
                );
            }

            return isUnplaceableScss(finding)
                ? 'Read the reason first, then apply the core changes below to your SCSS file by hand.'
                : 'Apply the core changes below to your SCSS file: your file replaces the core styles they change.';
        case OVERRIDE_FORMS.fullCopy:
            return `Your template is a full copy of the core template. Apply the core diff below to it.${describeMergeOutcome(finding)}`;
        case OVERRIDE_FORMS.tsRegistration:
            return `Your ${REGISTRATION_FILE_NAME} is a copy of the core registration file. Apply the core diff below to it.${describeMergeOutcome(finding)}`;
        default:
            return `Your file is a copy of the core file. Apply the core diff below to it.${describeMergeOutcome(finding)}`;
    }
};

export const describeShortAction = (finding: OverrideFinding): string => {
    const { blocks, members } = finding;
    const outdatedCount = finding.outdatedDecisions?.length ?? 0;
    const outdatedNote =
        outdatedCount === 0
            ? ''
            : `; check ${outdatedCount} earlier ${pluralize(outdatedCount, 'decision', 'decisions')} again`;

    switch (finding.kind) {
        case OVERRIDE_FORMS.extends: {
            const variables = findPendingVariables(finding).map(({ name }) => name);
            const places = [
                ...(blocks.length === 0 ? [] : [`${pluralize(blocks.length, 'block', 'blocks')} ${blocks.join(', ')}`]),
                ...(variables.length === 0
                    ? []
                    : [`${pluralize(variables.length, 'variable', 'variables')} ${variables.join(', ')}`]),
            ];

            return places.length === 0
                ? `bring the core diff into your template${outdatedNote}`
                : `copy the change into ${places.join(' and ')}${outdatedNote}`;
        }
        case OVERRIDE_FORMS.tsSubclass:
            return members.length === 0
                ? `bring the core diff into your class${outdatedNote}`
                : `copy the change into ${members.join(', ')}${outdatedNote}`;
        case OVERRIDE_FORMS.scss: {
            const changeCount = findPendingScssChanges(finding).length;

            if (isUnplaceableScss(finding)) {
                return `read the reason, then apply the style changes${outdatedNote}`;
            }

            return changeCount === 0
                ? `apply the core style change${outdatedNote}`
                : `apply ${changeCount} style ${pluralize(changeCount, 'change', 'changes')}${outdatedNote}`;
        }
        default:
            if (finding.mergesCleanly === true) {
                return `apply the core diff (merges cleanly)${outdatedNote}`;
            }

            return finding.mergesCleanly === false
                ? `merge the core diff by hand (conflicts)${outdatedNote}`
                : `apply the core diff${outdatedNote}`;
    }
};

const describeCoreChange = (finding: OverrideFinding): string =>
    JSON.stringify(finding.hunks.map(({ hunk }) => hunk.lines));

const isGroupable = (finding: OverrideFinding): boolean =>
    finding.kind === OVERRIDE_FORMS.tsRegistration &&
    finding.message === null &&
    finding.warnings.length === 0 &&
    finding.hunks.length > 0;

export const groupBySameCoreChange = (findings: OverrideFinding[]): OverrideFinding[][] => {
    const groups = new Map<string, OverrideFinding[]>();

    for (const finding of findings.filter(isGroupable)) {
        const key = describeCoreChange(finding);

        groups.set(key, [...(groups.get(key) ?? []), finding]);
    }

    return [...groups.values()].filter((group) => group.length >= MINIMUM_GROUPED_FILE_COUNT);
};
