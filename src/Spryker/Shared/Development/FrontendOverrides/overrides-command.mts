import type { OverrideApplication } from './applications/override-application.mts';
import { toDisplayLines, toDisplayText } from './display-text.mts';
import { OverrideReportError } from './errors.mts';
import { installSaveStateHook } from './history/composer-hook-installer.mts';
import { findSavedState, recordListState } from './history/saved-state.mts';
import { renderJsonReport } from './report/json-report-renderer.mts';
import { parseOverrideCommandLine, OVERRIDES_USAGE, PORT_TASK_FILE } from './override-command-line.mts';
import { OVERRIDE_STATUS } from './analysis/override-status.mts';
import { buildOverrideReport, type OverrideReport } from './report/override-report-builder.mts';
import { findProjectRoot } from './project-root.mts';
import { assertSupportedProject, readOverrideSpan } from './scan/override-span-reader.mts';
import { COLOR_PALETTE, PLAIN_PALETTE } from './report/terminal-palette.mts';
import { renderTerminalReport } from './report/terminal-report-renderer.mts';
import { writePortTask } from './task/port-task-writer.mts';
import { recordNewDecisions, renderRecordedDecisions } from './task/review-decision-recorder.mts';
import { assertTwigStructureAvailable, createTwigStructureReader } from './twig/twig-structure-php.mts';

interface OverridesCommandOptions {
    application: OverrideApplication;
    argumentList: string[];
    workingDirectory: string;
    isColorEnabled: boolean;
    reportProgress?: (message: string) => void;
}

export interface OverridesCommandResult {
    exitCode: number;
    output: string;
    errorOutput: string;
}

const COMMAND_NAME = 'frontend-overrides';

const filterReport = (report: OverrideReport, fileFilters: readonly string[]): OverrideReport =>
    fileFilters.length === 0
        ? report
        : {
              ...report,
              findings: report.findings.filter((finding) =>
                  fileFilters.some((filter) => finding.projectPath.includes(filter)),
              ),
          };

const isNothingLeftToPort = ({
    changedPackageCount,
    overrideCount,
    counts,
    ambiguousModules,
}: OverrideReport): boolean =>
    changedPackageCount > 0 &&
    overrideCount > 0 &&
    counts[OVERRIDE_STATUS.needsPort] === 0 &&
    counts[OVERRIDE_STATUS.coreFileRemoved] === 0 &&
    Object.keys(ambiguousModules).length === 0;

const appendNote = (text: string, note: string): string =>
    note === '' ? text : `${text}${text === '' ? '' : '\n'}${toDisplayLines(note)}\n`;

const isFileSystemError = (error: unknown): error is NodeJS.ErrnoException & { path: string } =>
    error instanceof Error &&
    typeof (error as NodeJS.ErrnoException).code === 'string' &&
    typeof (error as NodeJS.ErrnoException).path === 'string';

export const runOverridesCommand = async (options: OverridesCommandOptions): Promise<OverridesCommandResult> => {
    let note = '';

    try {
        const commandLine = parseOverrideCommandLine(options.argumentList);

        if (commandLine.isHelpRequested) {
            return { exitCode: 0, output: `${OVERRIDES_USAGE}\n`, errorOutput: '' };
        }

        const projectRoot = findProjectRoot(options.workingDirectory);

        await assertSupportedProject(options.application, projectRoot);
        note = await installSaveStateHook(projectRoot);

        await assertTwigStructureAvailable(projectRoot);

        const savedState = await findSavedState(projectRoot);
        const span = await readOverrideSpan({
            application: options.application,
            projectRoot,
            savedState,
            reportProgress: options.reportProgress,
        });
        const readTwigStructures = createTwigStructureReader(projectRoot);
        let fullReport = await buildOverrideReport(span, readTwigStructures, options.reportProgress);
        const recorded = await recordNewDecisions(projectRoot, fullReport);

        if (recorded !== null) {
            note = [note, renderRecordedDecisions(recorded)].filter((text) => text !== '').join('\n');
            fullReport = await buildOverrideReport(
                { ...span, reviewDecisions: recorded.reviewDecisions },
                readTwigStructures,
                options.reportProgress,
            );
        }

        const report = filterReport(fullReport, commandLine.fileFilters);

        const isWholeListShown = commandLine.format === 'text' && commandLine.fileFilters.length === 0;
        const isNothingLeft = isNothingLeftToPort(fullReport);
        const isListFinished = isWholeListShown && isNothingLeft;
        const isTaskWritten =
            commandLine.format === 'text' &&
            (commandLine.fileFilters.length === 0 ||
                report.findings.some((finding) => finding.status === OVERRIDE_STATUS.needsPort));

        if (isWholeListShown || !isNothingLeft) {
            await recordListState(projectRoot, isListFinished);
        }

        const portCount = isTaskWritten
            ? await writePortTask(projectRoot, report, options.application, commandLine.fileFilters)
            : 0;

        if (commandLine.format === 'json') {
            return { exitCode: 0, output: renderJsonReport(report), errorOutput: appendNote('', note) };
        }

        return {
            exitCode: 0,
            output: appendNote(
                renderTerminalReport(report, {
                    isVerbose: commandLine.isVerbose,
                    isEveryDetailShown: commandLine.isEveryDetailShown,
                    fileFilters: commandLine.fileFilters,
                    isListFinished,
                    portTaskPath: portCount === 0 ? null : PORT_TASK_FILE,
                    palette: options.isColorEnabled ? COLOR_PALETTE : PLAIN_PALETTE,
                }),
                note,
            ),
            errorOutput: '',
        };
    } catch (error) {
        if (error instanceof OverrideReportError) {
            return {
                exitCode: 1,
                output: '',
                errorOutput: `${appendNote('', note)}${COMMAND_NAME} failed. ${toDisplayLines(error.message)}\n`,
            };
        }

        if (isFileSystemError(error)) {
            return {
                exitCode: 1,
                output: '',
                errorOutput:
                    `${appendNote('', note)}${COMMAND_NAME} failed. ${toDisplayLines(error.message)}. ` +
                    `Make ${toDisplayText(error.path)} readable for the user that runs the report, then run the report again.\n`,
            };
        }

        throw error;
    }
};
