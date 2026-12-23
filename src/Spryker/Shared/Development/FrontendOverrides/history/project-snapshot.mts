import { readFile, readdir, stat } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { OverrideReportError, describeError, isMissingFileError } from '../errors.mts';

export interface ProjectSnapshot {
    listFiles(pathPrefix: string): Promise<string[]>;
    readFile(path: string): Promise<string | null>;
}

const PATH_SEPARATOR = '/';

const isFile = async (path: string): Promise<boolean> => {
    try {
        return (await stat(path)).isFile();
    } catch {
        return false;
    }
};

export const createDirectorySnapshot = (projectRoot: string): ProjectSnapshot => ({
    listFiles: async (pathPrefix) => {
        let entries;

        const directory = join(projectRoot, pathPrefix);

        try {
            entries = await readdir(directory, { recursive: true, withFileTypes: true });
        } catch (error) {
            if (isMissingFileError(error)) {
                return [];
            }

            throw new OverrideReportError(
                `${directory} cannot be read (${describeError(error)}), so its ` +
                    'overrides cannot be compared. Make the directory readable, then run the report again.',
            );
        }

        const paths: string[] = [];

        for (const entry of entries) {
            const absolutePath = join(entry.parentPath, entry.name);

            if (entry.isFile() || (entry.isSymbolicLink() && (await isFile(absolutePath)))) {
                paths.push(relative(projectRoot, absolutePath).split(sep).join(PATH_SEPARATOR));
            }
        }

        return paths.sort();
    },

    readFile: async (path) => {
        try {
            return await readFile(join(projectRoot, path), 'utf8');
        } catch (error) {
            if (isMissingFileError(error)) {
                return null;
            }

            throw error;
        }
    },
});
