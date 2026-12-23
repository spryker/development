import { toDisplayCode, toDisplayLines, toDisplayText } from '../display-text.mts';
import { CORE_CHANGE_PRESENCE, type CoreChangePresence } from '../analysis/core-change-presence.mts';
import { describeHunkHeader } from '../analysis/core-differ.mts';
import type { ClassifiedHunk, OverrideFinding } from '../analysis/override-finding.mts';
import { isTypeScriptForm, type OverrideForm } from '../analysis/override-status.mts';
import {
    REVIEW_DECISION_KINDS,
    type AppliedReviewDecision,
    type ReviewDecisionKind,
} from '../analysis/review-decisions.mts';
import type { ScssDeclarationChange } from '../scss/scss-finding-details.mts';
import { omitMixinSelectors } from '../scss/scss-statements.mts';
import { REGISTRATION_FILE_NAME } from '../typescript/typescript-override-form.mts';
import {
    describeAction,
    describeDecidedChanges,
    describeDecisionCounts,
    describeHiddenChanges,
    describeKind,
    describeOutdatedDecisions,
    describePackage,
    describeProjectEdits,
    describeProjectFile,
    findHunkDecision,
    findOutdatedHunkDecision,
    findOutdatedScssDecision,
    findPendingScssChanges,
    findScssDecision,
    groupSameDecisions,
    isSettledHunk,
    pluralize,
    readFileName,
    readModuleName,
} from './finding-text.mts';
import { INDENT, KIND_LABELS, VERBOSE_LIST_HINT } from './terminal-layout.mts';
import type { Palette } from './terminal-palette.mts';

const NESTED_INDENT = `${INDENT}${INDENT}`;
const CHANGE_COLUMN_WIDTH = 7;
const TOP_LEVEL_LABEL = '(top level)';
const RULE = '-'.repeat(78);
const LABEL_COLUMN_WIDTH = 13;
const DECISION_COLUMN_WIDTH = 13;
const DECISION_LABELS: Record<ReviewDecisionKind, string> = {
    [REVIEW_DECISION_KINDS.ported]: 'ported',
    [REVIEW_DECISION_KINDS.alreadyThere]: 'already there',
    [REVIEW_DECISION_KINDS.leftOut]: 'left out',
};
const SCSS_PRESENCE_NOTES: Record<CoreChangePresence, string> = {
    [CORE_CHANGE_PRESENCE.pending]: '',
    [CORE_CHANGE_PRESENCE.held]: '  (already in your file)',
    [CORE_CHANGE_PRESENCE.notApplicable]: '  (your file does not have this code)',
};

interface EntryRenderOptions {
    palette: Palette;
    isVerbose: boolean;
    isFiltered: boolean;
}

interface EntryRenderer {
    renderSectionTitle: (title: string) => string[];
    renderHunk: (classifiedHunk: ClassifiedHunk, kind: OverrideForm) => string[];
    renderNeedsPortEntry: (finding: OverrideFinding, position: number, total: number) => string[];
    renderDecidedEntry: (finding: OverrideFinding) => string[];
    renderGroupedRegistrationFiles: (group: OverrideFinding[], position: number, total: number) => string[];
}

export const createEntryRenderer = ({ palette, isVerbose, isFiltered }: EntryRenderOptions): EntryRenderer => {
    const renderSectionTitle = (title: string): string[] => ['', palette.heading(title), palette.muted(RULE), ''];

    const renderLabeledLine = (label: string, value: string): string =>
        `${INDENT}${palette.label(label.padEnd(LABEL_COLUMN_WIDTH))}${value}`;

    const colorizeDiffLine = (line: string): string => {
        if (line.startsWith('+')) {
            return palette.added(line);
        }

        return line.startsWith('-') ? palette.removed(line) : line;
    };

    const renderHunk = (classifiedHunk: ClassifiedHunk, kind: OverrideForm): string[] => {
        const unit = isTypeScriptForm(kind) ? 'member' : 'block';
        const blocks =
            classifiedHunk.coreBlockNames.length === 0
                ? ''
                : palette.muted(`  in ${unit} ${toDisplayCode(classifiedHunk.coreBlockNames.join(' > '))}`);

        return [
            '',
            `${INDENT}${palette.label(describeHunkHeader(classifiedHunk.hunk))}${blocks}`,
            ...classifiedHunk.hunk.lines.map((line) => `${INDENT}${colorizeDiffLine(toDisplayCode(line))}`),
        ];
    };

    const renderDecision = (decision: AppliedReviewDecision, indent: string): string =>
        `${indent}${palette.success(DECISION_LABELS[decision.decision].padEnd(DECISION_COLUMN_WIDTH))} ${toDisplayText(decision.note)}`;

    const renderOutdatedDecision = (decision: AppliedReviewDecision, indent: string): string =>
        `${indent}${palette.warning(`earlier: ${DECISION_LABELS[decision.decision]}`)}  ${toDisplayText(decision.note)}`;

    const renderDiffTitle = (title: string): string =>
        `${INDENT}${palette.label(title)} ${palette.muted('(- removed by core, + added by core)')}`;

    const describeProjectNote = (change: ScssDeclarationChange): string => {
        if (change.presence !== CORE_CHANGE_PRESENCE.pending) {
            return SCSS_PRESENCE_NOTES[change.presence];
        }

        const line = change.projectLine === undefined || change.projectLine === null ? null : change.projectLine;

        if (change.outweighedBy !== undefined) {
            const { selector, property, value } = change.outweighedBy;

            return `  (your rule${line === null ? '' : `, line ${line}`}: ${toDisplayCode(`${selector}  ${property}: ${value}`)})`;
        }

        if (change.projectSetsProperty && change.projectValue !== null) {
            return `  (your file${line === null ? '' : `, line ${line}`}: ${toDisplayCode(change.projectValue)})`;
        }

        return line === null ? '' : `  (your file: line ${line})`;
    };

    const describeScssChange = (change: ScssDeclarationChange): string => {
        const selectors = omitMixinSelectors(change.selectorPath);
        const location = selectors.length === 0 ? TOP_LEVEL_LABEL : selectors.join(' > ');
        const values =
            change.change === 'changed'
                ? `${change.oldValue} -> ${change.newValue}`
                : (change.change === 'added' ? change.newValue : change.oldValue)!;
        const label = change.change.padEnd(CHANGE_COLUMN_WIDTH);
        const coloredLabel =
            change.change === 'added'
                ? palette.added(label)
                : change.change === 'removed'
                  ? palette.removed(label)
                  : palette.warning(label);
        const projectNote = describeProjectNote(change);

        return `${NESTED_INDENT}${coloredLabel} ${palette.muted(toDisplayCode(location))}  ${toDisplayCode(`${change.property}: ${values}`)}${projectNote === '' ? '' : palette.muted(projectNote)}`;
    };

    const renderNeedsPortHunks = (finding: OverrideFinding): string[] => {
        const unreachedHunks = finding.hunks.filter((classifiedHunk) => !classifiedHunk.reachesProject);
        const arrivingHunkCount = finding.hunks.length - unreachedHunks.length;
        const decidedHunkCount = unreachedHunks.filter(
            (hunk) => !isSettledHunk(hunk) && findHunkDecision(finding, hunk) !== undefined,
        ).length;
        const listedHunks = isVerbose
            ? unreachedHunks
            : unreachedHunks.filter((hunk) => !isSettledHunk(hunk) && findHunkDecision(finding, hunk) === undefined);
        const settledHunkCount = isVerbose ? 0 : unreachedHunks.length - listedHunks.length - decidedHunkCount;
        const place = isTypeScriptForm(finding.kind) ? 'replaced members' : 'replaced blocks and variables';

        return [
            '',
            renderDiffTitle('Core diff'),
            ...listedHunks.flatMap((classifiedHunk) => {
                const decision = findHunkDecision(finding, classifiedHunk);
                const outdatedDecision = findOutdatedHunkDecision(finding, classifiedHunk);

                return [
                    ...renderHunk(classifiedHunk, finding.kind),
                    ...(decision === undefined ? [] : [renderDecision(decision, INDENT)]),
                    ...(outdatedDecision === undefined ? [] : [renderOutdatedDecision(outdatedDecision, INDENT)]),
                ];
            }),
            ...(settledHunkCount === 0
                ? []
                : ['', `${INDENT}${palette.muted(describeHiddenChanges(settledHunkCount, 'hunk', 'hunks'))}`]),
            ...(decidedHunkCount === 0 || isVerbose
                ? []
                : ['', `${INDENT}${palette.muted(describeDecidedChanges(decidedHunkCount, 'hunk', 'hunks'))}`]),
            ...(arrivingHunkCount > 0
                ? [
                      '',
                      `${INDENT}${palette.muted(
                          `(${arrivingHunkCount} more ${pluralize(arrivingHunkCount, 'hunk', 'hunks')} outside the ${place} ${pluralize(arrivingHunkCount, 'arrives by itself', 'arrive by themselves')})`,
                      )}`,
                  ]
                : []),
        ];
    };

    const renderScssChanges = (finding: OverrideFinding): string[] => {
        const { declarationChanges, baseHooks } = finding.scss!;
        const pendingChanges = findPendingScssChanges(finding);
        const listedChanges = isVerbose ? declarationChanges : pendingChanges;
        const decidedChangeCount = isVerbose
            ? 0
            : declarationChanges.filter((change) => findScssDecision(finding, change) !== undefined).length;
        const hiddenChangeCount = declarationChanges.length - listedChanges.length - decidedChangeCount;

        return [
            ...(listedChanges.length === 0
                ? []
                : [
                      '',
                      `${INDENT}${palette.label('Core changes')} ${palette.muted('(apply them in your file)')}`,
                      ...listedChanges.flatMap((change) => {
                          const decision = findScssDecision(finding, change);
                          const outdatedDecision = findOutdatedScssDecision(finding, change);

                          return [
                              describeScssChange(change),
                              ...(outdatedDecision === undefined
                                  ? []
                                  : [renderOutdatedDecision(outdatedDecision, `${NESTED_INDENT}${INDENT}`)]),
                              ...(decision === undefined
                                  ? []
                                  : [renderDecision(decision, `${NESTED_INDENT}${INDENT}`)]),
                          ];
                      }),
                      ...(hiddenChangeCount <= 0
                          ? []
                          : [
                                `${NESTED_INDENT}${palette.muted(describeHiddenChanges(hiddenChangeCount, 'core change', 'core changes'))}`,
                            ]),
                      ...(decidedChangeCount === 0
                          ? []
                          : [
                                `${NESTED_INDENT}${palette.muted(describeDecidedChanges(decidedChangeCount, 'core change', 'core changes'))}`,
                            ]),
                  ]),
            ...(baseHooks.length === 0
                ? []
                : [renderLabeledLine('Base hook', `core also added ${toDisplayCode(baseHooks.join(', '))}`)]),
            ...(isVerbose
                ? ['', renderDiffTitle('Core diff'), ...finding.hunks.flatMap((hunk) => renderHunk(hunk, finding.kind))]
                : []),
        ];
    };

    const renderEntryTitle = (position: string, name: string, description: string): string =>
        `${palette.muted(position)} ${palette.bold(name)}  ${palette.muted(description)}`;

    const renderCommonLines = (finding: OverrideFinding): string[] => [
        renderLabeledLine('Core file', `${finding.corePath}  ${palette.muted(`(${describePackage(finding)})`)}`),
    ];

    const renderNeedsPortEntry = (finding: OverrideFinding, position: number, total: number): string[] => [
        renderEntryTitle(
            `[${position}/${total}]`,
            readFileName(finding.projectPath),
            `${describeKind(finding.kind)}, ${readModuleName(finding.projectPath)}`,
        ),
        renderLabeledLine('Your file', describeProjectFile(finding)),
        renderLabeledLine('What to do', palette.action(describeAction(finding))),
        ...(finding.message === null ? [] : [renderLabeledLine('Reason', toDisplayLines(finding.message))]),
        ...renderCommonLines(finding),
        renderLabeledLine('Your edits', describeProjectEdits(finding)),
        ...(finding.outdatedDecisions === undefined
            ? []
            : [
                  renderLabeledLine(
                      'Check again',
                      palette.warning(
                          describeOutdatedDecisions(finding.outdatedDecisions.length, finding.projectFileHash ?? ''),
                      ),
                  ),
              ]),
        ...finding.warnings.map((warning) => renderLabeledLine('Warning', palette.warning(toDisplayLines(warning)))),
        ...(finding.scss === null ? renderNeedsPortHunks(finding) : renderScssChanges(finding)),
        '',
    ];

    const renderDecidedChanges = (finding: OverrideFinding): string[] => {
        if (finding.scss !== null) {
            return [
                '',
                `${INDENT}${palette.label('Decided core changes')}`,
                ...finding.scss.declarationChanges.flatMap((change) => {
                    const decision = findScssDecision(finding, change);

                    return decision === undefined
                        ? []
                        : [describeScssChange(change), renderDecision(decision, `${NESTED_INDENT}${INDENT}`)];
                }),
            ];
        }

        return [
            '',
            renderDiffTitle('Decided core changes'),
            ...finding.hunks.flatMap((classifiedHunk) => {
                const decision = findHunkDecision(finding, classifiedHunk);

                return decision === undefined
                    ? []
                    : [...renderHunk(classifiedHunk, finding.kind), renderDecision(decision, INDENT)];
            }),
        ];
    };

    const renderDecidedEntry = (finding: OverrideFinding): string[] => {
        const decisions = finding.reviewDecisions ?? [];

        return [
            renderEntryTitle(
                '[decided]',
                readFileName(finding.projectPath),
                `${describeKind(finding.kind)}, ${readModuleName(finding.projectPath)}`,
            ),
            renderLabeledLine('Your file', describeProjectFile(finding)),
            ...renderCommonLines(finding),
            renderLabeledLine('Decisions', describeDecisionCounts(decisions)),
            ...(isFiltered || isVerbose
                ? renderDecidedChanges(finding)
                : groupSameDecisions(decisions).map(
                      ({ decision, count }) =>
                          `${renderDecision(decision, NESTED_INDENT)}${count === 1 ? '' : palette.muted(`  (${count} changes)`)}`,
                  )),
            '',
        ];
    };

    const renderGroupedRegistrationFiles = (group: OverrideFinding[], position: number, total: number): string[] => [
        renderEntryTitle(
            `[${position}/${total}]`,
            `${group.length} copies of ${REGISTRATION_FILE_NAME}`,
            `${KIND_LABELS.typeScript}, component registration files`,
        ),
        renderLabeledLine(
            'What to do',
            palette.action(
                `Core changed all ${group.length} files in the same way. Apply the core diff below to each copy.`,
            ),
        ),
        renderLabeledLine('Your files', isVerbose ? '' : `${group.length} copies${VERBOSE_LIST_HINT}`),
        ...(isVerbose
            ? group.map(
                  (finding) =>
                      `${NESTED_INDENT}${finding.projectPath}  ${palette.muted(`(${describePackage(finding)})`)}`,
              )
            : []),
        '',
        renderDiffTitle('Core diff'),
        ...group[0].hunks.flatMap((classifiedHunk) => renderHunk(classifiedHunk, group[0].kind)),
        '',
    ];

    return {
        renderSectionTitle,
        renderHunk,
        renderNeedsPortEntry,
        renderDecidedEntry,
        renderGroupedRegistrationFiles,
    };
};
