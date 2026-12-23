import { readFile, realpath, stat } from 'node:fs/promises';
import { join, sep } from 'node:path';
import { OverrideReportError, describeError, isMissingFileError } from '../errors.mts';
import type { OverrideSide } from './override-types.mts';

export interface CoreFiles {
    isPresent(packageName: string, corePath: string, side: OverrideSide, isPackageChanged: boolean): Promise<boolean>;
    read(packageName: string, corePath: string, side: OverrideSide, isPackageChanged: boolean): Promise<string | null>;
}

const describeUnreadablePath = (path: string, error: unknown): OverrideReportError =>
    new OverrideReportError(
        `${path} cannot be read (${describeError(error)}), so the report cannot ` +
            'compare the core file. Make the directory readable, then run the report again.',
    );

const describeOutsideLink = (path: string, realPath: string, packageDirectory: string): OverrideReportError =>
    new OverrideReportError(
        `${path} leads to ${realPath}, outside the package directory ${packageDirectory}, so the report does not read ` +
            'it. Check why the package links there, reinstall it with composer, then run the report again.',
    );

export const createCoreFiles = (vendorDirectory: string, savedVendorDirectory: string): CoreFiles => {
    const resolveLocation = (packageName: string, corePath: string, side: OverrideSide, isPackageChanged: boolean) => {
        const packageDirectory = join(
            side === 'from' && isPackageChanged ? savedVendorDirectory : vendorDirectory,
            packageName,
        );

        return { packageDirectory, path: join(packageDirectory, corePath) };
    };

    const resolveRealPath = async (...location: [string, string, OverrideSide, boolean]): Promise<string | null> => {
        const { packageDirectory, path } = resolveLocation(...location);
        let realPath: string;
        let realPackageDirectory: string;

        try {
            [realPath, realPackageDirectory] = await Promise.all([realpath(path), realpath(packageDirectory)]);
        } catch (error) {
            if (isMissingFileError(error)) {
                return null;
            }

            throw describeUnreadablePath(path, error);
        }

        if (!realPath.startsWith(`${realPackageDirectory}${sep}`)) {
            throw describeOutsideLink(path, realPath, packageDirectory);
        }

        return realPath;
    };

    return {
        isPresent: async (...location) => {
            const realPath = await resolveRealPath(...location);

            if (realPath === null) {
                return false;
            }

            try {
                return (await stat(realPath)).isFile();
            } catch (error) {
                throw describeUnreadablePath(resolveLocation(...location).path, error);
            }
        },

        read: async (...location) => {
            const realPath = await resolveRealPath(...location);

            if (realPath === null) {
                return null;
            }

            try {
                return await readFile(realPath, 'utf8');
            } catch (error) {
                if (isMissingFileError(error)) {
                    return null;
                }

                throw describeUnreadablePath(resolveLocation(...location).path, error);
            }
        },
    };
};
