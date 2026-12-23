import { describeHunkHeader } from '../analysis/core-differ.mts';
import type { OverrideReport } from './override-report-builder.mts';
import type { ClassifiedHunk, OverrideFinding } from '../analysis/override-finding.mts';
import { OVERRIDE_STATUS, isTypeScriptForm } from '../analysis/override-status.mts';
import { collectUndecidedChanges, summarizeHunk, summarizeScssChange } from '../analysis/review-decisions.mts';

const REPORT_SCHEMA_VERSION = 1;
export const JSON_INDENTATION = 4;

const mapHunk = (classifiedHunk: ClassifiedHunk): Record<string, unknown> => ({
    id: classifiedHunk.hunk.id,
    summary: summarizeHunk(classifiedHunk),
    header: describeHunkHeader(classifiedHunk.hunk),
    oldStart: classifiedHunk.hunk.oldStart,
    oldLines: classifiedHunk.hunk.oldLineCount,
    newStart: classifiedHunk.hunk.newStart,
    newLines: classifiedHunk.hunk.newLineCount,
    coreBlocks: classifiedHunk.coreBlockNames,
    replacingBlocks: classifiedHunk.replacingBlockNames,
    replacedVariables: classifiedHunk.replacedVariables ?? [],
    reachesProject: classifiedHunk.reachesProject,
    presence: classifiedHunk.presence ?? null,
    lines: classifiedHunk.hunk.lines,
});

const mapScssDetails = (finding: OverrideFinding): Record<string, unknown> =>
    finding.scss === null
        ? {}
        : {
              placement: finding.scss.placement,
              declarationChanges: finding.scss.declarationChanges.map(({ id, ...change }) => ({
                  id,
                  summary: summarizeScssChange(change),
                  ...change,
              })),
              syntaxKinds: finding.scss.syntaxKinds,
              baseHooks: finding.scss.baseHooks,
          };

export const mapReportEntry = (finding: OverrideFinding, applicationId: string): Record<string, unknown> => ({
    application: applicationId,
    projectPath: finding.projectPath,
    corePath: finding.corePath,
    package: finding.packageName,
    previousPackage: finding.previousPackageName,
    versionFrom: finding.versionFrom,
    versionTo: finding.versionTo,
    kind: finding.kind,
    status: finding.status,
    blocks: finding.blocks,
    ...(isTypeScriptForm(finding.kind) ? { members: finding.members } : {}),
    hunks: finding.hunks.map(mapHunk),
    ...mapScssDetails(finding),
    mergesCleanly: finding.mergesCleanly,
    projectFileChanged: finding.projectFileChanged,
    message: finding.message,
    ...(finding.coreSource === undefined ? {} : { coreSource: finding.coreSource }),
    ...(finding.projectFileHash === undefined ? {} : { projectFileHash: finding.projectFileHash }),
    ...(finding.reviewDecisions === undefined ? {} : { reviewDecisions: finding.reviewDecisions }),
    ...(finding.outdatedDecisions === undefined ? {} : { outdatedDecisions: finding.outdatedDecisions }),
    ...(finding.status === OVERRIDE_STATUS.needsPort
        ? { openChanges: collectUndecidedChanges(finding).map(({ id, summary }) => ({ id, summary })) }
        : {}),
    warnings: finding.warnings,
});

export const renderJsonReport = (report: OverrideReport): string =>
    `${JSON.stringify(
        {
            schemaVersion: REPORT_SCHEMA_VERSION,
            from: report.from,
            summary: {
                changedPackages: report.changedPackageCount,
                overrides: report.overrideCount,
                counts: report.counts,
            },
            unmappedModules: report.unmappedModules,
            ambiguousModules: report.ambiguousModules,
            unusedReviewDecisions: report.unusedReviewDecisions,
            entries: report.findings.map((finding) => mapReportEntry(finding, report.applicationId)),
        },
        null,
        JSON_INDENTATION,
    )}\n`;
