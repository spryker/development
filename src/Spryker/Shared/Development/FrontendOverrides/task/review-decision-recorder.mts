import { rm } from 'node:fs/promises';
import { replaceFile } from '../file-replacement.mts';
import { NEW_DECISIONS_PATH, REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import { join } from 'node:path';
import { toDisplayText } from '../display-text.mts';
import { InvalidInputError, OverrideReportError, describeError, readOptionalFile } from '../errors.mts';
import {
    REVIEW_DECISION_KINDS,
    collectOpenChanges,
    describeDecisionKey,
    isReviewDecisionKind,
    parseReviewDecisions,
    type ReviewDecision,
    type ReviewDecisionKind,
} from '../analysis/review-decisions.mts';
import { pluralize } from '../report/finding-text.mts';
import { JSON_INDENTATION } from '../report/json-report-renderer.mts';
import type { OverrideReport } from '../report/override-report-builder.mts';

const REVIEW_DECISIONS_SCHEMA_VERSION = 1;

interface NewDecision {
    projectPath: string;
    change: string;
    decision: ReviewDecisionKind;
    note: string;
}

interface CompletedDecision extends NewDecision {
    what: string;
    projectFileHash: string;
}

interface RecordedDecisions {
    addedCount: number;
    removedCount: number;
    reviewDecisions: ReviewDecision[];
}

const buildInputError = (problem: string): InvalidInputError =>
    new InvalidInputError(
        `${NEW_DECISIONS_PATH} ${problem} No decision was recorded. Correct the file, or delete it to see the list ` +
            'without these decisions, then run the report again.',
    );

const readNewDecision = (value: unknown, position: number): NewDecision => {
    const record = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>;
    const { projectPath, change, decision, note } = record;

    if (
        typeof projectPath !== 'string' ||
        typeof change !== 'string' ||
        typeof note !== 'string' ||
        !isReviewDecisionKind(decision)
    ) {
        throw buildInputError(
            `has an item at position ${position} without the text fields "projectPath", "change" and "note", or ` +
                `with a "decision" that is not one of ${Object.values(REVIEW_DECISION_KINDS).join(', ')}.`,
        );
    }

    return { projectPath, change, decision, note };
};

const parseNewDecisions = (source: string): NewDecision[] => {
    let document: unknown;

    try {
        document = JSON.parse(source);
    } catch (error) {
        throw buildInputError(`is not valid JSON (${(error as Error).message}).`);
    }

    if (!Array.isArray(document)) {
        throw buildInputError('does not hold a JSON list of decisions.');
    }

    return document.map((item, index) => readNewDecision(item, index + 1));
};

const completeDecision = (
    report: OverrideReport,
    { projectPath, change, decision, note }: NewDecision,
): CompletedDecision => {
    const finding = report.findings.find(
        (candidate) => candidate.projectPath === projectPath && candidate.projectFileHash !== undefined,
    );
    const openChange =
        finding === undefined ? undefined : collectOpenChanges(finding).find((candidate) => candidate.id === change);

    if (finding?.projectFileHash === undefined || openChange === undefined) {
        throw buildInputError(
            `names the change "${toDisplayText(change)}" of ${toDisplayText(projectPath)}, which is not an open core change in the report now. ` +
                'Take projectPath and change from an entry.json of the last run of the report.',
        );
    }

    return { projectPath, change, what: openChange.summary, projectFileHash: finding.projectFileHash, decision, note };
};

const readRecordedDecisions = (source: string | null): { key: string; record: unknown }[] => {
    const decisions = parseReviewDecisions(source);
    const records = source === null ? [] : (JSON.parse(source) as { decisions: unknown[] }).decisions;

    return decisions.map((decision, index) => ({ key: describeDecisionKey(decision), record: records[index] }));
};

const removeNewDecisions = async (path: string): Promise<void> => {
    try {
        await rm(path);
    } catch (error) {
        throw new OverrideReportError(
            `${path} cannot be removed (${describeError(error)}), but its decisions are recorded in ` +
                `${REVIEW_DECISIONS_PATH}. Delete the file, then run the report again.`,
        );
    }
};

export const recordNewDecisions = async (
    projectRoot: string,
    report: OverrideReport,
): Promise<RecordedDecisions | null> => {
    const newDecisionsPath = join(projectRoot, NEW_DECISIONS_PATH);
    const newDecisionsSource = await readOptionalFile(newDecisionsPath);

    if (newDecisionsSource === null) {
        return null;
    }

    const newDecisions = parseNewDecisions(newDecisionsSource).map((decision) => completeDecision(report, decision));
    const decisionsPath = join(projectRoot, REVIEW_DECISIONS_PATH);
    const unusedKeys = new Set(report.unusedReviewDecisions.map(describeDecisionKey));
    const newKeys = new Set(newDecisions.map(describeDecisionKey));
    const recordedDecisions = readRecordedDecisions(await readOptionalFile(decisionsPath));
    const keptDecisions = recordedDecisions.flatMap(({ key, record }) =>
        unusedKeys.has(key) || newKeys.has(key) ? [] : [record],
    );
    const removedCount = recordedDecisions.filter(({ key }) => unusedKeys.has(key) && !newKeys.has(key)).length;
    const content = `${JSON.stringify(
        { schemaVersion: REVIEW_DECISIONS_SCHEMA_VERSION, decisions: [...keptDecisions, ...newDecisions] },
        null,
        JSON_INDENTATION,
    )}\n`;

    try {
        await replaceFile(decisionsPath, content);
    } catch (error) {
        throw new OverrideReportError(
            `${decisionsPath} cannot be written (${describeError(error)}). Make it writable, then run the report again.`,
        );
    }

    await removeNewDecisions(newDecisionsPath);

    return { addedCount: newDecisions.length, removedCount, reviewDecisions: parseReviewDecisions(content) };
};

export const renderRecordedDecisions = ({ addedCount, removedCount, reviewDecisions }: RecordedDecisions): string =>
    [
        `Moved ${addedCount} ${pluralize(addedCount, 'decision', 'decisions')} from ${NEW_DECISIONS_PATH} to ` +
            `${REVIEW_DECISIONS_PATH}, which now holds ${reviewDecisions.length}.`,
        ...(removedCount === 0
            ? []
            : [
                  `Removed ${removedCount} ${pluralize(removedCount, 'decision', 'decisions')} that ` +
                      `${pluralize(removedCount, 'matches', 'match')} no open core change of this list: the change was ` +
                      'ported literally since, core changed it again, or the id was wrong.',
              ]),
    ].join('\n');
