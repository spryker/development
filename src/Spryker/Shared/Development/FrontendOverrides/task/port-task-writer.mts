import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { OverrideApplication } from '../applications/override-application.mts';
import type { OverrideFinding } from '../analysis/override-finding.mts';
import { OVERRIDE_STATUS, type ListedStatus } from '../analysis/override-status.mts';
import { toDisplayText } from '../display-text.mts';
import { OverrideReportError, describeError } from '../errors.mts';
import { PORT_TASK_DIRECTORY } from '../history/saved-state.mts';
import { OVERRIDES_COMMAND, PORT_TASK_FILE } from '../override-command-line.mts';
import { JSON_INDENTATION, mapReportEntry } from '../report/json-report-renderer.mts';
import type { OverrideReport } from '../report/override-report-builder.mts';
import { quoteArgument } from '../report/command-text.mts';

const ENTRIES_DIRECTORY_NAME = 'entries';
const PORT_TASK_STEPS = new URL('port-task.md', import.meta.url);
const DEVELOPER_STATUSES: readonly ListedStatus[] = [OVERRIDE_STATUS.coreFileRemoved];
const formatReportCommand = (prefix: string, fileFilters: readonly string[]): string =>
    [prefix, ...fileFilters.map(quoteArgument)].join(' ');

const describeEntryFolder = (index: number): string =>
    `${ENTRIES_DIRECTORY_NAME}/${String(index + 1).padStart(2, '0')}`;

const TABLE_CELL_SEPARATOR = '|';

const describeVersions = ({ packageName, versionFrom, versionTo }: OverrideFinding): string =>
    `${packageName} ${versionFrom ?? 'new'} -> ${versionTo ?? 'removed'}`.replaceAll(
        TABLE_CELL_SEPARATOR,
        `\\${TABLE_CELL_SEPARATOR}`,
    );

const renderHeader = (report: OverrideReport, fileFilters: readonly string[]): string => {
    const dockerCommand = formatReportCommand(`docker/sdk cli ${OVERRIDES_COMMAND}`, fileFilters);
    const command = formatReportCommand(OVERRIDES_COMMAND, fileFilters);

    return [
        "# Port the core changes into the project's frontend overrides",
        '',
        `The override report (\`${OVERRIDES_COMMAND}\`) wrote this task. A composer update changed core files that the ` +
            'project files below override, and the change does not reach them by itself. Port each change, prove it ' +
            'with the report, record what you decided, and report to the developer.',
        '',
        `The report command: \`${dockerCommand}\` in a project that runs the docker SDK, \`${command}\` otherwise. ` +
            `Run it from the project root. The report compares the state saved before the composer update (\`${report.from}\`) with the project now. Paths in ` +
            `this task are relative to \`${PORT_TASK_DIRECTORY}/\`, project paths to the project root.`,
    ].join('\n');
};

const renderPortEntries = (findings: readonly OverrideFinding[]): string =>
    [
        `## Entries to port (${findings.length})`,
        '',
        '| Folder | Kind | Project file | Package |',
        '|---|---|---|---|',
        ...findings.map(
            (finding, index) =>
                `| \`${describeEntryFolder(index)}\` | ${finding.kind} | \`${finding.projectPath}\` | ${describeVersions(finding)} |`,
        ),
    ].join('\n');

const renderDeveloperEntries = (findings: readonly OverrideFinding[]): string[] =>
    findings.length === 0
        ? []
        : [
              [
                  `## Entries for the developer (${findings.length})`,
                  '',
                  'These need a decision of the developer, not a port. Do not change them; name them in your summary.',
                  '',
                  ...findings.map((finding) =>
                      `- \`${finding.projectPath}\` (${finding.status}): ${toDisplayText(finding.message ?? '')}`.trim(),
                  ),
              ].join('\n'),
          ];

const writeEntry = async (
    taskDirectory: string,
    applicationId: string,
    finding: OverrideFinding,
    index: number,
): Promise<void> => {
    const folder = join(taskDirectory, describeEntryFolder(index));
    const extension = extname(finding.corePath);
    const { coreSource, ...findingWithoutSource } = finding;

    await mkdir(folder, { recursive: true });
    await Promise.all([
        writeFile(join(folder, `core-before${extension}`), coreSource?.before ?? ''),
        writeFile(join(folder, `core-after${extension}`), coreSource?.after ?? ''),
        writeFile(
            join(folder, 'entry.json'),
            `${JSON.stringify(mapReportEntry(findingWithoutSource, applicationId), null, JSON_INDENTATION)}\n`,
        ),
    ]);
};

const describeUnwritableTask = (taskDirectory: string, error: unknown): OverrideReportError =>
    new OverrideReportError(
        `The task for an AI assistant cannot be written to ${taskDirectory} (${describeError(error)}). Make that ` +
            'directory writable, then run the report again.',
    );

const readPackagedText = async (url: URL): Promise<string> => {
    try {
        return await readFile(url, 'utf8');
    } catch (error) {
        throw new OverrideReportError(
            `${fileURLToPath(url)} of spryker/development cannot be read (${describeError(error)}), so the task for ` +
                'an AI assistant cannot be written. Reinstall spryker/development with composer, then run the report again.',
        );
    }
};

export const writePortTask = async (
    projectRoot: string,
    report: OverrideReport,
    application: OverrideApplication,
    fileFilters: readonly string[],
): Promise<number> => {
    const portFindings = report.findings.filter((finding) => finding.status === OVERRIDE_STATUS.needsPort);
    const developerFindings = report.findings.filter((finding) => DEVELOPER_STATUSES.includes(finding.status));
    const taskDirectory = join(projectRoot, PORT_TASK_DIRECTORY);
    const entriesDirectory = join(taskDirectory, ENTRIES_DIRECTORY_NAME);
    const taskPath = join(projectRoot, PORT_TASK_FILE);

    try {
        await rm(entriesDirectory, { recursive: true, force: true });

        if (portFindings.length === 0) {
            await rm(taskPath, { force: true });

            return 0;
        }

        await Promise.all(
            portFindings.map((finding, index) => writeEntry(taskDirectory, report.applicationId, finding, index)),
        );
    } catch (error) {
        throw describeUnwritableTask(taskDirectory, error);
    }

    const [steps, rules] = await Promise.all([
        readPackagedText(PORT_TASK_STEPS),
        readPackagedText(application.portRules),
    ]);

    try {
        await writeFile(
            taskPath,
            [
                renderHeader(report, fileFilters),
                renderPortEntries(portFindings),
                ...renderDeveloperEntries(developerFindings),
                steps.trim(),
                rules.trim(),
            ].join('\n\n') + '\n',
        );
    } catch (error) {
        throw describeUnwritableTask(taskDirectory, error);
    }

    return portFindings.length;
};
