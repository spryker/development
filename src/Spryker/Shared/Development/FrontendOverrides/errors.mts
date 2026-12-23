import { readFile } from 'node:fs/promises';

export const MISSING_FILE_ERROR_CODES: readonly string[] = ['ENOENT', 'ENOTDIR', 'EISDIR'];

export const isMissingFileError = (error: unknown): boolean =>
    MISSING_FILE_ERROR_CODES.includes((error as NodeJS.ErrnoException).code ?? '');

export const describeError = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export const readOptionalFile = async (path: string): Promise<string | null> => {
    try {
        return await readFile(path, 'utf8');
    } catch (error) {
        if (isMissingFileError(error)) {
            return null;
        }

        throw error;
    }
};

export class OverrideReportError extends Error {}

export class GitCommandError extends OverrideReportError {}

export class InvalidInputError extends OverrideReportError {}

export class LockUnreadableError extends OverrideReportError {}

export class UnsupportedProjectLayoutError extends OverrideReportError {}

export class TwigStructureUnavailableError extends OverrideReportError {}
