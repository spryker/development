import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OverrideReportError, describeError, isMissingFileError } from '../../errors.mts';
import {
    createOverrideConfiguration,
    readBuildConfiguration,
    type BuildConfigurationSource,
} from '../../scan/override-configuration.mts';
import {
    OVERRIDE_FILE_EXTENSIONS,
    SOURCE_DIRECTORY,
    THEME_DIRECTORY_NAME,
    type OverrideKind,
} from '../../scan/override-types.mts';
import type { ApplicationLayout, CoreFileName, LayerFile } from '../override-application.mts';

export const YVES_LAYERS = { yves: 'Yves', shared: 'Shared' } as const;

const FALLBACK_DEFAULT_THEME = 'default';
const BUILD_CONFIGURATION_SOURCE: BuildConfigurationSource = {
    path: 'data/cache/Yves/frontend/build-config.json',
    command: 'vendor/bin/console frontend:yves:build',
};
const NAMESPACE_CONFIGURATION_PATH = 'config/Yves/frontend-build-config.json';
const PROJECT_FILE_PATTERN = new RegExp(
    `^(${Object.values(YVES_LAYERS).join('|')})/([^/]+)/${THEME_DIRECTORY_NAME}/([^/]+)/(.+)\\.(${OVERRIDE_FILE_EXTENSIONS.join('|')})$`,
);
const CORE_FILE_PATTERN = new RegExp(`^${SOURCE_DIRECTORY}/([^/]+)/[^/]+/([^/]+)/${THEME_DIRECTORY_NAME}/[^/]+/(.+)$`);

export const parseYvesCoreFilePath = (corePath: string): CoreFileName | null => {
    const matches = CORE_FILE_PATTERN.exec(corePath);

    return matches === null ? null : { coreNamespace: matches[1], moduleName: matches[2], relativePath: matches[3] };
};

const asNonEmptyString = (value: unknown): string | null => (typeof value === 'string' && value !== '' ? value : null);

const readCodeBuckets = (projectRoot: string): string[] => {
    const path = join(projectRoot, NAMESPACE_CONFIGURATION_PATH);
    let namespaceConfiguration: unknown;

    try {
        namespaceConfiguration = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
        if (isMissingFileError(error)) {
            return [];
        }

        throw new OverrideReportError(
            `${path} cannot be read as JSON (${describeError(error)}), so the report does not know the code buckets ` +
                `of the project. The Yves build reads the same file: fix it, then run the report again.`,
        );
    }

    const namespaces = (namespaceConfiguration as { namespaces?: unknown } | null)?.namespaces;

    return Array.isArray(namespaces)
        ? [
              ...new Set(
                  namespaces.flatMap((namespace: unknown) => {
                      const codeBucket = asNonEmptyString((namespace as { codeBucket?: unknown } | null)?.codeBucket);

                      return codeBucket === null ? [] : [codeBucket];
                  }),
              ),
          ]
        : [];
};

export const openYvesLayout = (projectRoot: string): ApplicationLayout => {
    const buildConfiguration = readBuildConfiguration(projectRoot, BUILD_CONFIGURATION_SOURCE);
    const defaultThemeName = asNonEmptyString(buildConfiguration.defaultTheme) ?? FALLBACK_DEFAULT_THEME;
    const themeNames = [asNonEmptyString(buildConfiguration.theme), defaultThemeName];

    return {
        configuration: createOverrideConfiguration(projectRoot, buildConfiguration, readCodeBuckets(projectRoot)),

        getCoreModulePattern: (coreNamespace, layer) => `*/*/${SOURCE_DIRECTORY}/${coreNamespace}/${layer}/*`,

        coreThemeDirectory: `${THEME_DIRECTORY_NAME}/${defaultThemeName}`,

        parseProjectFilePath: (pathInNamespace): LayerFile | null => {
            const matches = PROJECT_FILE_PATTERN.exec(pathInNamespace);

            return matches === null || !themeNames.includes(matches[3])
                ? null
                : {
                      layer: matches[1],
                      moduleDirectoryName: matches[2],
                      relativePath: `${matches[4]}.${matches[5]}`,
                      kind: matches[5] as OverrideKind,
                  };
        },

        buildCoreFilePath: ({ coreNamespace, moduleName, relativePath }, layer) =>
            `${SOURCE_DIRECTORY}/${coreNamespace}/${layer}/${moduleName}/${THEME_DIRECTORY_NAME}/${defaultThemeName}/${relativePath}`,
    };
};
