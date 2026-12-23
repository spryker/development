import { toDisplayCode, toDisplayLines, toDisplayText } from '../display-text.mts';
import type { OverrideFinding } from '../analysis/override-finding.mts';
import { OVERRIDE_STATUS, type ListedStatus } from '../analysis/override-status.mts';
import { REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import { REGISTRATION_FILE_NAME } from '../typescript/typescript-override-form.mts';
import { describeCommand } from './command-text.mts';
import {
    compareByPriority,
    describeDecisionCounts,
    describeFileInModule,
    describeKind,
    describePackage,
    describeRemovedCoreFile,
    describeShortAction,
    findFilterFor,
    groupBySameCoreChange,
    pluralize,
    readModuleName,
    truncate,
} from './finding-text.mts';
import type { OverrideReport } from './override-report-builder.mts';
import { createEntryRenderer } from './terminal-entry-renderer.mts';
import { INDENT, KIND_LABELS, VERBOSE_LIST_HINT } from './terminal-layout.mts';
import type { Palette } from './terminal-palette.mts';

const TO_DO_POSITION_WIDTH = 4;
const TO_DO_KIND_WIDTH = 10;
const TO_DO_MODULE_WIDTH_LIMIT = 34;
const TO_DO_FILE_WIDTH_LIMIT = 42;
const PRIORITY_NOTE = 'Order: TypeScript first (behaviour), then Twig (markup, features), then SCSS (styles).';
const DECISIONS_HINT =
    `Ported a change in your own way, had it before, or left it out on purpose? Record it in ${REVIEW_DECISIONS_PATH}, ` +
    'so the next run lists only the work that is left.';
import { renderSummary } from './terminal-summary-renderer.mts';

interface TerminalRenderOptions {
    isVerbose: boolean;
    isEveryDetailShown: boolean;
    fileFilters: readonly string[];
    isListFinished: boolean;
    portTaskPath: string | null;
    palette: Palette;
}

interface ToDoItem {
    kind: string;
    module: string;
    file: string;
    action: string;
}

export const renderTerminalReport = (report: OverrideReport, options: TerminalRenderOptions): string => {
    const { isVerbose, isEveryDetailShown, fileFilters, isListFinished, portTaskPath, palette } = options;
    const isFiltered = fileFilters.length > 0;
    const isDetailShown = isEveryDetailShown || isFiltered;
    const { renderSectionTitle, renderHunk, renderNeedsPortEntry, renderDecidedEntry, renderGroupedRegistrationFiles } =
        createEntryRenderer({ palette, isVerbose, isFiltered });

    const findByStatus = (status: ListedStatus): OverrideFinding[] =>
        report.findings.filter((finding) => finding.status === status);

    const renderToDo = (items: ToDoItem[], exampleFile: string): string[] => {
        const moduleWidth = Math.min(TO_DO_MODULE_WIDTH_LIMIT, Math.max(...items.map((item) => item.module.length)));
        const fileWidth = Math.min(TO_DO_FILE_WIDTH_LIMIT, Math.max(...items.map((item) => item.file.length)));

        return [
            ...renderSectionTitle(
                `TO DO: ${items.length} ${pluralize(items.length, 'file needs', 'files need')} the core change`,
            ),
            ...items.map(
                (item, index) =>
                    `${palette.muted(String(index + 1).padStart(TO_DO_POSITION_WIDTH))}  ` +
                    `${item.kind.padEnd(TO_DO_KIND_WIDTH)} ` +
                    `${truncate(item.module, moduleWidth).padEnd(moduleWidth)}  ` +
                    `${palette.bold(truncate(item.file, fileWidth).padEnd(fileWidth))}  ` +
                    `${palette.action(item.action)}`,
            ),
            '',
            palette.muted(PRIORITY_NOTE),
            ...(isDetailShown
                ? []
                : [
                      `Details of one file:   ${palette.action(describeCommand(exampleFile))}`,
                      `Details of every file: ${palette.action(describeCommand('--all'))}`,
                  ]),
            ...(portTaskPath === null
                ? []
                : [`Port with an AI assistant: ask it ${palette.action(`"Do the task in ${portTaskPath}"`)}`]),
            '',
            palette.muted(DECISIONS_HINT),
            palette.muted(`The format of that file: ${describeCommand('--help')}`),
        ];
    };

    const renderNeedsPort = (): string[] => {
        const findings = findByStatus(OVERRIDE_STATUS.needsPort);
        const groups = groupBySameCoreChange(findings);
        const groupedFindings = new Set(groups.flat());
        const listedFindings = findings.filter((finding) => !groupedFindings.has(finding)).sort(compareByPriority);
        const total = listedFindings.length + groups.length;

        if (total === 0) {
            return [];
        }

        const exampleFile =
            listedFindings.length === 0 ? REGISTRATION_FILE_NAME : findFilterFor(listedFindings[0], report.findings);
        const toDoItems: ToDoItem[] = [
            ...listedFindings.map((finding) => ({
                kind: describeKind(finding.kind),
                module: readModuleName(finding.projectPath),
                file: describeFileInModule(finding, listedFindings),
                action: describeShortAction(finding),
            })),
            ...groups.map((group) => ({
                kind: KIND_LABELS.typeScript,
                module: `${group.length} modules`,
                file: REGISTRATION_FILE_NAME,
                action: 'apply the same core diff to each copy',
            })),
        ];

        return [
            ...(isFiltered ? [] : renderToDo(toDoItems, exampleFile)),
            ...(isDetailShown
                ? [
                      ...renderSectionTitle(
                          isFiltered
                              ? `TO DO: ${total} matching ${pluralize(total, 'file needs', 'files need')} the core change`
                              : 'DETAILS: what to change, file by file',
                      ),
                      ...listedFindings.flatMap((finding, index) => renderNeedsPortEntry(finding, index + 1, total)),
                      ...groups.flatMap((group, index) =>
                          renderGroupedRegistrationFiles(group, listedFindings.length + index + 1, total),
                      ),
                  ]
                : []),
        ];
    };

    const renderDecided = (): string[] => {
        const findings = findByStatus(OVERRIDE_STATUS.reviewed).sort(compareByPriority);

        if (findings.length === 0) {
            return [];
        }

        const title = `DECIDED: ${findings.length} ${pluralize(findings.length, 'file', 'files')} with every core change decided in ${REVIEW_DECISIONS_PATH}`;

        if (isDetailShown) {
            return [...renderSectionTitle(title), ...findings.flatMap(renderDecidedEntry)];
        }

        const rows = findings.map((finding) => ({
            module: readModuleName(finding.projectPath),
            file: describeFileInModule(finding, findings),
            decisionCounts: describeDecisionCounts(finding.reviewDecisions ?? []),
        }));
        const moduleWidth = Math.min(TO_DO_MODULE_WIDTH_LIMIT, Math.max(...rows.map((row) => row.module.length)));
        const fileWidth = Math.min(TO_DO_FILE_WIDTH_LIMIT, Math.max(...rows.map((row) => row.file.length)));

        return [
            ...renderSectionTitle(title),
            ...rows.map(
                (row) =>
                    `${INDENT}${truncate(row.module, moduleWidth).padEnd(moduleWidth)}  ` +
                    `${palette.bold(truncate(row.file, fileWidth).padEnd(fileWidth))}  ${row.decisionCounts}`,
            ),
            '',
            `Notes and core changes of one file: ${palette.action(describeCommand(findFilterFor(findings[0], report.findings)))}`,
        ];
    };

    const renderBaseHookAdded = (): string[] => {
        const findings = findByStatus(OVERRIDE_STATUS.baseHookAdded);

        if (findings.length === 0 || !isVerbose) {
            return [];
        }

        return [
            ...renderSectionTitle('CORE BASE HOOK ADDED: SCSS overrides'),
            `Core gained a base hook, an extension point, in ${findings.length} ${pluralize(findings.length, 'file', 'files')} the project overrides. ` +
                `It does nothing until a mixin of that name exists: a project that keeps a full copy of a core file ` +
                `to change it can replace the copy with a hook mixin.`,
            ...findings.map(
                (finding) =>
                    `${finding.projectPath}  ${palette.muted(`(${describePackage(finding)})`)}: ${toDisplayCode(finding.scss!.baseHooks.join(', '))}`,
            ),
            '',
        ];
    };

    const renderProblems = (status: ListedStatus): string[] => {
        const findings = findByStatus(status);

        if (findings.length === 0) {
            return [];
        }

        return [
            ...renderSectionTitle(status.toUpperCase().replaceAll('-', ' ')),
            ...findings.flatMap((finding) => [
                palette.bold(finding.projectPath),
                `${INDENT}${palette.muted(describePackage(finding))}`,
                `${INDENT}${toDisplayLines(finding.message ?? describeRemovedCoreFile(finding))}`,
            ]),
            '',
        ];
    };

    const renderCompactSection = (status: ListedStatus, title: string): string[] => {
        const findings = findByStatus(status);

        if (findings.length === 0 || !(isVerbose || isFiltered)) {
            return [];
        }

        return [
            ...renderSectionTitle(title),
            ...findings.flatMap((finding) => [
                `${finding.projectPath}  ${palette.muted(`(${describePackage(finding)})`)}${finding.message === null ? '' : `: ${toDisplayLines(finding.message)}`}`,
                ...(isVerbose
                    ? finding.hunks.flatMap((classifiedHunk) => renderHunk(classifiedHunk, finding.kind))
                    : []),
            ]),
            '',
        ];
    };

    const renderUnusedDecisions = (): string[] => {
        const decisions = report.unusedReviewDecisions;

        if (decisions.length === 0 || isFiltered) {
            return [];
        }

        return [
            `${palette.warning('warning:')} ${decisions.length} ${pluralize(decisions.length, 'decision', 'decisions')} in ${REVIEW_DECISIONS_PATH} ` +
                `${pluralize(decisions.length, 'matches', 'match')} no open core change: the change was ported literally, core changed it again, ` +
                `or the id is wrong. Remove ${pluralize(decisions.length, 'it', 'them')} so the file stays short` +
                `${isVerbose ? ':' : `${VERBOSE_LIST_HINT}.`}`,
            ...(isVerbose
                ? decisions.map(
                      (decision) =>
                          `${INDENT}${toDisplayText(decision.projectPath)}  ${palette.muted(toDisplayText(decision.change))}  ${toDisplayText(decision.note)}`,
                  )
                : []),
        ];
    };

    const renderFilterMiss = (): string[] =>
        isFiltered && report.findings.length === 0
            ? [
                  '',
                  palette.warning(
                      `No listed override matches ${fileFilters.map((filter) => `"${filter}"`).join(', ')}. ` +
                          'Pass a file name from the TO DO list or a part of its path. An override whose core file did not change is not listed.',
                  ),
              ]
            : [];

    const renderFooter = (): string[] => [
        '',
        ...renderUnusedDecisions(),
        ...(report.unmappedModules.length === 0
            ? []
            : [
                  `${report.unmappedModules.length} project modules map to no core package and are not compared` +
                      (isVerbose ? `: ${toDisplayText(report.unmappedModules.join(', '))}` : '. Their names: -v.'),
              ]),
        ...(Object.keys(report.ambiguousModules).length === 0
            ? []
            : [
                  `${Object.keys(report.ambiguousModules).length} project modules map to several core packages and are not compared: ${toDisplayText(Object.keys(report.ambiguousModules).join(', '))}`,
              ]),
        palette.muted(
            'The command changes no project file except its composer hook in composer.json. Every status and list: -v. ' +
                'Machine-readable report: --format=json.',
        ),
    ];

    const lines = [
        ...renderSummary(report, { palette, isVerbose, isFiltered, isListFinished }),
        ...renderFilterMiss(),
        ...renderNeedsPort(),
        ...renderDecided(),
        ...renderProblems(OVERRIDE_STATUS.coreFileRemoved),
        ...renderBaseHookAdded(),
        ...renderCompactSection(
            OVERRIDE_STATUS.alreadyPorted,
            'ALREADY PORTED: overrides whose project file already holds the core change',
        ),
        ...renderCompactSection(
            OVERRIDE_STATUS.arrives,
            'ARRIVES: Twig, TypeScript and SCSS overrides that receive the core change by themselves',
        ),
        ...renderCompactSection(
            OVERRIDE_STATUS.overrideRemoved,
            'OVERRIDE REMOVED: overrides the project deleted inside the span',
        ),
        ...renderCompactSection(
            OVERRIDE_STATUS.notApplicable,
            'NOT APPLICABLE: the core change replaces or removes code the project file does not have',
        ),
        ...renderCompactSection(
            OVERRIDE_STATUS.syntaxOnly,
            'SYNTAX ONLY: SCSS overrides whose core file changed in syntax only',
        ),
        ...renderFooter(),
    ];

    return `${lines.filter((line, index) => line !== '' || lines[index - 1] !== '').join('\n')}\n`;
};
