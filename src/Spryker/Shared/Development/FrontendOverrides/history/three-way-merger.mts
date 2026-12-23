import { runGitAllowingExitCodes } from './git-process-runner.mts';
import { withTemporaryContentFiles } from './temporary-content-files.mts';

const MERGE_ARGUMENTS = ['merge-file', '-p', '--'];
const MAXIMUM_CONFLICT_COUNT = 127;
const MERGE_EXIT_CODES = Array.from({ length: MAXIMUM_CONFLICT_COUNT + 1 }, (_value, index) => index);

export const mergesCleanly = async (
    projectContent: string,
    oldCoreContent: string,
    newCoreContent: string,
): Promise<boolean> => {
    const result = await withTemporaryContentFiles([projectContent, oldCoreContent, newCoreContent], (paths) =>
        runGitAllowingExitCodes([...MERGE_ARGUMENTS, ...paths], { allowedExitCodes: MERGE_EXIT_CODES }),
    );

    return result.exitCode === 0;
};
