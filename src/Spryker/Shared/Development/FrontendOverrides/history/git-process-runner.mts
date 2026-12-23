import { toDisplayText } from '../display-text.mts';
import { GitCommandError } from '../errors.mts';
import { runProcess, type FinishedProcess } from '../process-runner.mts';

const GIT_BINARY = 'git';
const TIMEOUT_MILLISECONDS = 120_000;
const MAXIMUM_PROCESS_COUNT = 8;
const ERROR_OUTPUT_LENGTH = 400;
const FIXED_ENVIRONMENT = {
    LC_ALL: 'C',
};

interface GitRunOptions {
    allowedExitCodes?: number[];
}

interface GitResult {
    output: Buffer;
    exitCode: number;
}

const describeCommand = (argumentList: string[]): string => [GIT_BINARY, ...argumentList].join(' ');

const describeTimeout = (argumentList: string[]): string =>
    `The git command "${describeCommand(argumentList)}" did not finish within ${Math.round(TIMEOUT_MILLISECONDS / 1000)} ` +
    `seconds. Run the report again; if it stops here again, run the command by hand to see what blocks it.`;

const describeFailure = (argumentList: string[], finished: FinishedProcess): string =>
    `The git command "${describeCommand(argumentList)}" failed with exit code ${finished.exitCode}: ` +
    `${toDisplayText(finished.errorOutput.trim()).slice(0, ERROR_OUTPUT_LENGTH)}. ` +
    `Check that git is installed and works, then run the report again.`;

const describeStartFailure = (argumentList: string[], reason: string): string =>
    `The git command "${describeCommand(argumentList)}" could not be started: ${reason}. ` +
    `Install git and make it available on the PATH, then run the report again.`;

let runningProcessCount = 0;
const waitingStarts: Array<() => void> = [];

const waitForFreeProcess = async (): Promise<void> => {
    if (runningProcessCount < MAXIMUM_PROCESS_COUNT) {
        runningProcessCount++;

        return;
    }

    await new Promise<void>((start) => waitingStarts.push(start));
};

const releaseProcess = (): void => {
    const startNext = waitingStarts.shift();

    if (startNext === undefined) {
        runningProcessCount--;
    } else {
        startNext();
    }
};

const execute = async (argumentList: string[]): Promise<FinishedProcess> => {
    await waitForFreeProcess();

    try {
        return await runProcess({
            executable: GIT_BINARY,
            argumentList,
            environment: FIXED_ENVIRONMENT,
            timeoutMilliseconds: TIMEOUT_MILLISECONDS,
        });
    } finally {
        releaseProcess();
    }
};

export const runGitAllowingExitCodes = async (
    argumentList: string[],
    options: GitRunOptions = {},
): Promise<GitResult> => {
    const finished = await execute(argumentList);

    if (finished.startFailure !== null) {
        throw new GitCommandError(describeStartFailure(argumentList, finished.startFailure));
    }

    if (finished.isTimedOut) {
        throw new GitCommandError(describeTimeout(argumentList));
    }

    if (finished.exitCode === null || !(options.allowedExitCodes ?? [0]).includes(finished.exitCode)) {
        throw new GitCommandError(describeFailure(argumentList, finished));
    }

    return { output: finished.output, exitCode: finished.exitCode };
};
