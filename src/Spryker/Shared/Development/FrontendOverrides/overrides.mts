import type { OverridesCommandResult } from './overrides-command.mts';

const DISABLING_FORCE_COLOR_VALUES = ['0', 'false'];

const isColorForced = (value: string | undefined): boolean =>
    value !== undefined && !DISABLING_FORCE_COLOR_VALUES.includes(value);

const PROGRESS_LINE_RESET = '\r\u001B[K';
const MISSING_PACKAGE_PATTERN = /^Cannot find package '([^']+)'/;

const findMissingPackage = (error: unknown): string | null => {
    const { code, message } = error as NodeJS.ErrnoException;

    return code === 'ERR_MODULE_NOT_FOUND' ? (MISSING_PACKAGE_PATTERN.exec(message)?.[1] ?? null) : null;
};

const describeMissingPackage = (packageName: string): string =>
    `frontend-overrides failed. The npm package "${packageName}" that the report reads your files with is not installed in ` +
    `${process.cwd()}. Run "npm install" in the project root, in the same container that runs this command ` +
    `(docker/sdk cli npm install), then run the report again.\n`;

const reportProgress =
    process.stderr.isTTY === true
        ? (message: string): void => {
              process.stderr.write(`${PROGRESS_LINE_RESET}frontend-overrides: ${message}...`);
          }
        : undefined;

const runCommand = async (): Promise<OverridesCommandResult> => {
    try {
        const { runOverridesCommand } = await import('./overrides-command.mts');
        const { yvesApplication } = await import('./applications/yves/yves-application.mts');

        return await runOverridesCommand({
            application: yvesApplication,
            argumentList: process.argv.slice(2),
            workingDirectory: process.cwd(),
            isColorEnabled:
                process.env.NO_COLOR === undefined &&
                (process.stdout.isTTY === true || isColorForced(process.env.FORCE_COLOR)),
            reportProgress,
        });
    } catch (error) {
        const missingPackage = findMissingPackage(error);

        if (missingPackage === null) {
            throw error;
        }

        return { exitCode: 1, output: '', errorOutput: describeMissingPackage(missingPackage) };
    }
};

const result = await runCommand();

if (reportProgress !== undefined) {
    process.stderr.write(PROGRESS_LINE_RESET);
}

process.stdout.write(result.output);
process.stderr.write(result.errorOutput);
process.exitCode = result.exitCode;
