import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OverrideReportError, describeError } from '../errors.mts';

export const VENDOR_DIRECTORY = 'vendor';

export interface BuildConfigurationSource {
    path: string;
    command: string;
}

interface BuildConfiguration {
    coreNamespaces: string[];
    projectNamespaces: string[];
    theme?: unknown;
    defaultTheme?: unknown;
}

export interface OverrideConfiguration {
    projectRoot: string;
    vendorDirectory: string;
    projectNamespaces: string[];
    coreNamespaces: string[];
    codeBuckets: string[];
}

const isBuildConfiguration = (value: unknown): value is BuildConfiguration => {
    const candidate = value as Partial<BuildConfiguration> | null;

    return (
        typeof candidate === 'object' &&
        candidate !== null &&
        Array.isArray(candidate.coreNamespaces) &&
        Array.isArray(candidate.projectNamespaces)
    );
};

export const readBuildConfiguration = (projectRoot: string, source: BuildConfigurationSource): BuildConfiguration => {
    const filePath = join(projectRoot, source.path);

    if (!existsSync(filePath)) {
        throw new OverrideReportError(
            `The build configuration ${filePath} does not exist. ` +
                `The overrides report takes the project namespaces and the themes from it, and the ` +
                `backend writes it. Run "${source.command}" in the project, then run the report again.`,
        );
    }

    let buildConfiguration: unknown;

    try {
        buildConfiguration = JSON.parse(readFileSync(filePath, 'utf8'));
    } catch (error) {
        throw new OverrideReportError(
            `The build configuration ${filePath} cannot be read as JSON ` +
                `(${describeError(error)}). ` +
                `Run "${source.command}" in the project to write it again, then run the report again.`,
        );
    }

    if (!isBuildConfiguration(buildConfiguration)) {
        throw new OverrideReportError(
            `The build configuration ${filePath} is not a JSON object with the lists "coreNamespaces" and ` +
                `"projectNamespaces". Run "${source.command}" in the project to write it again, then run the report again.`,
        );
    }

    return buildConfiguration;
};

export const createOverrideConfiguration = (
    projectRoot: string,
    buildConfiguration: BuildConfiguration,
    codeBuckets: string[],
): OverrideConfiguration => ({
    projectRoot,
    vendorDirectory: join(projectRoot, VENDOR_DIRECTORY),
    projectNamespaces: buildConfiguration.projectNamespaces,
    coreNamespaces: buildConfiguration.coreNamespaces,
    codeBuckets,
});
