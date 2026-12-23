import { hashText } from './change-identity.mts';
import { CORE_CHANGE_PRESENCE } from './core-change-presence.mts';
import { InvalidInputError } from '../errors.mts';
import { REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import { collectReplacingBlockNames } from '../twig/extends-override-analyzer.mts';
import type { ClassifiedHunk, OverrideFinding } from './override-finding.mts';
import { OVERRIDE_FORMS, OVERRIDE_STATUS } from './override-status.mts';
import { omitMixinSelectors, type ScssStatementChange } from '../scss/scss-statements.mts';

export const REVIEW_DECISION_KINDS = {
    ported: 'ported',
    alreadyThere: 'already-there',
    leftOut: 'left-out',
} as const;

export type ReviewDecisionKind = (typeof REVIEW_DECISION_KINDS)[keyof typeof REVIEW_DECISION_KINDS];

export interface ReviewDecision {
    projectPath: string;
    change: string;
    projectFileHash: string | null;
    decision: ReviewDecisionKind;
    note: string;
}

export interface AppliedReviewDecision {
    change: string;
    decision: ReviewDecisionKind;
    note: string;
}

interface ReviewDecisionOutcome {
    finding: OverrideFinding;
    usedDecisions: ReviewDecision[];
}

const SUMMARY_TEXT_LIMIT = 90;
const WHITESPACE_PATTERN = /\s+/g;
const WINDOWS_LINE_END_PATTERN = /\r\n/g;
const CHANGED_LINE_PATTERN = /^[-+]\s*\S/;
const TELLING_LINE_PATTERN = /[A-Za-z]{3}/;
const REVIEWED_MESSAGE = `Every core change of this file is decided in ${REVIEW_DECISIONS_PATH}.`;

export const hashProjectSource = (source: string): string => hashText(source.replace(WINDOWS_LINE_END_PATTERN, '\n'));

const shorten = (text: string): string =>
    text.length > SUMMARY_TEXT_LIMIT ? `${text.slice(0, SUMMARY_TEXT_LIMIT - 3)}...` : text;

export const summarizeHunk = (classifiedHunk: ClassifiedHunk): string => {
    const changedLines = classifiedHunk.hunk.lines.filter((line) => CHANGED_LINE_PATTERN.test(line));
    const firstChange = changedLines.find((line) => TELLING_LINE_PATTERN.test(line)) ?? changedLines[0] ?? ' ';
    const place =
        classifiedHunk.coreBlockNames.length === 0
            ? `line ${classifiedHunk.hunk.newStart}`
            : `block ${classifiedHunk.coreBlockNames[classifiedHunk.coreBlockNames.length - 1]}`;

    return shorten(
        `${place}, ${changedLines.length} changed ${changedLines.length === 1 ? 'line' : 'lines'}: ${firstChange[0]} ${firstChange.slice(1).replace(WHITESPACE_PATTERN, ' ').trim()}`,
    );
};

export const summarizeScssChange = (change: ScssStatementChange): string => {
    const place = omitMixinSelectors(change.selectorPath).join(' > ');
    const value =
        change.change === 'changed' ? `${change.oldValue} -> ${change.newValue}` : (change.newValue ?? change.oldValue);

    return shorten(`${change.change} ${place === '' ? '(top level)' : place} ${change.property}: ${value}`);
};

const buildFileError = (problem: string): InvalidInputError =>
    new InvalidInputError(
        `${REVIEW_DECISIONS_PATH} ${problem} ` +
            'Correct the file, or delete it to see every core change as open again.',
    );

export const isReviewDecisionKind = (value: unknown): value is ReviewDecisionKind =>
    (Object.values(REVIEW_DECISION_KINDS) as unknown[]).includes(value);

const readDecision = (value: unknown, position: number): ReviewDecision => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    const { projectPath, change, projectFileHash, decision, note } = record;

    if (typeof projectPath !== 'string' || typeof change !== 'string' || typeof note !== 'string') {
        throw buildFileError(
            `has a decision at position ${position} without the text fields "projectPath", "change" and "note".`,
        );
    }

    if (!isReviewDecisionKind(decision)) {
        throw buildFileError(
            `has a decision at position ${position} whose "decision" is not one of ${Object.values(REVIEW_DECISION_KINDS).join(', ')}.`,
        );
    }

    return {
        projectPath,
        change,
        projectFileHash: typeof projectFileHash === 'string' ? projectFileHash : null,
        decision,
        note,
    };
};

export const describeDecisionKey = ({ projectPath, change }: { projectPath: string; change: string }): string =>
    `${projectPath}\0${change}`;

export const parseReviewDecisions = (source: string | null): ReviewDecision[] => {
    if (source === null) {
        return [];
    }

    let document: unknown;

    try {
        document = JSON.parse(source);
    } catch (error) {
        throw buildFileError(`is not valid JSON (${(error as Error).message}).`);
    }

    const decisions = (document as { decisions?: unknown } | null)?.decisions;

    if (!Array.isArray(decisions)) {
        throw buildFileError('has no "decisions" list.');
    }

    return decisions.map((decision, index) => readDecision(decision, index + 1));
};

const isOpenHunk = (classifiedHunk: ClassifiedHunk): boolean =>
    !classifiedHunk.reachesProject &&
    (classifiedHunk.presence === undefined || classifiedHunk.presence === CORE_CHANGE_PRESENCE.pending);

interface OpenChange {
    id: string;
    summary: string;
    hunk: ClassifiedHunk | null;
}

export const collectOpenChanges = (finding: OverrideFinding): OpenChange[] => {
    const pendingScssChanges = (finding.scss?.declarationChanges ?? []).filter(
        (change) => change.presence === CORE_CHANGE_PRESENCE.pending,
    );

    return pendingScssChanges.length > 0
        ? pendingScssChanges.map((change) => ({ id: change.id, summary: summarizeScssChange(change), hunk: null }))
        : finding.hunks.filter(isOpenHunk).map((classifiedHunk) => ({
              id: classifiedHunk.hunk.id,
              summary: summarizeHunk(classifiedHunk),
              hunk: classifiedHunk,
          }));
};

const describeDecision = ({ change, decision, note }: ReviewDecision): AppliedReviewDecision => ({
    change,
    decision,
    note,
});

export const applyReviewDecisions = (
    finding: OverrideFinding,
    decisions: readonly ReviewDecision[],
    projectFileHash: string,
): ReviewDecisionOutcome => {
    if (finding.status !== OVERRIDE_STATUS.needsPort) {
        return { finding, usedDecisions: [] };
    }

    const decisionsByChange = new Map(
        decisions
            .filter((decision) => decision.projectPath === finding.projectPath)
            .map((decision) => [decision.change, decision]),
    );
    const openChanges = collectOpenChanges(finding);
    const usedDecisions = openChanges.flatMap(({ id }) => {
        const decision = decisionsByChange.get(id);

        return decision === undefined ? [] : [decision];
    });
    const isCurrent = (decision: ReviewDecision): boolean => decision.projectFileHash === projectFileHash;
    const appliedDecisions = usedDecisions.filter(isCurrent).map(describeDecision);
    const outdatedDecisions = usedDecisions.filter((decision) => !isCurrent(decision)).map(describeDecision);
    const decidedChanges = new Set(appliedDecisions.map((decision) => decision.change));
    const withDecisions: OverrideFinding = {
        ...finding,
        ...(appliedDecisions.length === 0 ? {} : { reviewDecisions: appliedDecisions }),
        ...(outdatedDecisions.length === 0 ? {} : { outdatedDecisions }),
    };

    if (appliedDecisions.length === 0) {
        return { finding: withDecisions, usedDecisions };
    }

    if (appliedDecisions.length === openChanges.length) {
        return {
            finding: { ...withDecisions, status: OVERRIDE_STATUS.reviewed, message: REVIEWED_MESSAGE },
            usedDecisions,
        };
    }

    const undecidedHunks = openChanges.flatMap(({ id, hunk }) =>
        hunk === null || decidedChanges.has(id) ? [] : [hunk],
    );

    return {
        finding:
            finding.kind === OVERRIDE_FORMS.extends
                ? { ...withDecisions, blocks: collectReplacingBlockNames(undecidedHunks) }
                : withDecisions,
        usedDecisions,
    };
};

export const collectUndecidedChanges = (finding: OverrideFinding): OpenChange[] =>
    collectOpenChanges(finding).filter(
        ({ id }) => !(finding.reviewDecisions ?? []).some((decision) => decision.change === id),
    );
