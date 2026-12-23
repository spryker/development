import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { OverrideReportError } from '../errors.mts';

const DIRECTORY_PREFIX = 'frontend-overrides-';

export const withTemporaryContentFiles = async <Result,>(
    contents: readonly string[],
    callback: (paths: string[]) => Promise<Result>,
): Promise<Result> => {
    let directory: string;

    try {
        directory = await mkdtemp(join(tmpdir(), DIRECTORY_PREFIX));
    } catch (error) {
        throw new OverrideReportError(
            `A temporary directory for the core diff cannot be created in ${tmpdir()}: ${(error as Error).message}. ` +
                `Check that the directory exists, is writable and has free space, then run the report again.`,
        );
    }

    try {
        const paths = contents.map((_content, index) => join(directory, String(index)));

        try {
            await Promise.all(contents.map((content, index) => writeFile(paths[index], content)));
        } catch (error) {
            throw new OverrideReportError(
                `A temporary file for the core diff cannot be written in ${directory}: ${(error as Error).message}. ` +
                    `Check that ${tmpdir()} is writable and has free space, then run the report again.`,
            );
        }

        return await callback(paths);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
};
