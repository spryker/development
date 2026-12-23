import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { OverrideReportError } from './errors.mts';
import { LOCK_FILE_NAME } from './history/lock.mts';

export const findProjectRoot = (startDirectory: string): string => {
    let directory = resolve(startDirectory);

    while (!existsSync(join(directory, LOCK_FILE_NAME))) {
        const parentDirectory = dirname(directory);

        if (parentDirectory === directory) {
            throw new OverrideReportError(
                `No ${LOCK_FILE_NAME} was found in ${resolve(startDirectory)} or any directory above it, so the ` +
                    `project root is unknown. Run the report inside a project that installs the Spryker modules with composer.`,
            );
        }

        directory = parentDirectory;
    }

    return directory;
};
