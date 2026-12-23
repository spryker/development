import type { ApplicationLayout } from '../applications/override-application.mts';
import { buildModuleKey, type ModulePackageMap } from './module-package-map.mts';
import type { CoreFiles } from './core-files.mts';
import type { OverrideConfiguration } from './override-configuration.mts';
import {
    SOURCE_DIRECTORY,
    type OverrideKind,
    type OverrideSide,
    type PointOverride,
    type PointScan,
} from './override-types.mts';
import type { ProjectSnapshot } from '../history/project-snapshot.mts';

interface ProjectFile {
    path: string;
    layer: string;
    moduleName: string;
    relativePath: string;
    kind: OverrideKind;
}

const PATH_SEPARATOR = '/';

const getModuleKey = (projectFile: ProjectFile): string => buildModuleKey(projectFile.layer, projectFile.moduleName);

const resolveModuleName = (
    configuration: OverrideConfiguration,
    modulePackageMap: ModulePackageMap,
    layer: string,
    directoryName: string,
): string => {
    const moduleName = configuration.codeBuckets
        .filter((codeBucket) => directoryName.endsWith(codeBucket))
        .map((codeBucket) => directoryName.slice(0, -codeBucket.length))
        .find((name) => modulePackageMap.has(buildModuleKey(layer, name)));

    return moduleName ?? directoryName;
};

const parseProjectFile = (
    layout: ApplicationLayout,
    modulePackageMap: ModulePackageMap,
    path: string,
    namespaceDirectory: string,
): ProjectFile | null => {
    const layerFile = layout.parseProjectFilePath(path.slice(namespaceDirectory.length + 1));

    if (layerFile === null) {
        return null;
    }

    const { layer, moduleDirectoryName, relativePath, kind } = layerFile;

    return {
        path,
        layer,
        moduleName: resolveModuleName(layout.configuration, modulePackageMap, layer, moduleDirectoryName),
        relativePath,
        kind,
    };
};

export const collectProjectFiles = async (
    layout: ApplicationLayout,
    modulePackageMap: ModulePackageMap,
    snapshot: ProjectSnapshot,
): Promise<ProjectFile[]> => {
    const projectFiles: ProjectFile[] = [];

    for (const namespace of layout.configuration.projectNamespaces) {
        const namespaceDirectory = `${SOURCE_DIRECTORY}${PATH_SEPARATOR}${namespace}`;
        const paths = (await snapshot.listFiles(namespaceDirectory)).sort();

        for (const path of paths) {
            const projectFile = parseProjectFile(layout, modulePackageMap, path, namespaceDirectory);

            if (projectFile !== null) {
                projectFiles.push(projectFile);
            }
        }
    }

    return projectFiles;
};

export const scanProjectFiles = async (
    layout: ApplicationLayout,
    modulePackageMap: ModulePackageMap,
    coreFiles: CoreFiles,
    projectFiles: readonly ProjectFile[],
    side: OverrideSide,
    changedPackageNames: ReadonlySet<string>,
): Promise<PointScan> => {
    const overrides: PointOverride[] = [];
    const ambiguousModules: Record<string, string[]> = {};
    const ambiguousProjectPaths: string[] = [];
    const unmappedModules = new Set<string>();

    for (const projectFile of projectFiles) {
        const moduleKey = getModuleKey(projectFile);
        const locations = modulePackageMap.get(moduleKey) ?? [];

        if (locations.length === 0) {
            unmappedModules.add(moduleKey);
            continue;
        }

        if (locations.length > 1) {
            ambiguousModules[moduleKey] = locations.map((location) => location.packageName);
            ambiguousProjectPaths.push(projectFile.path);
            continue;
        }

        const [location] = locations;
        const corePath = layout.buildCoreFilePath(
            {
                coreNamespace: location.coreNamespace,
                moduleName: projectFile.moduleName,
                relativePath: projectFile.relativePath,
            },
            projectFile.layer,
        );

        if (
            await coreFiles.isPresent(
                location.packageName,
                corePath,
                side,
                changedPackageNames.has(location.packageName),
            )
        ) {
            overrides.push({
                projectPath: projectFile.path,
                corePath,
                packageName: location.packageName,
                moduleName: projectFile.moduleName,
                layer: projectFile.layer,
                kind: projectFile.kind,
            });
        }
    }

    return {
        overrides,
        ambiguousModules,
        ambiguousProjectPaths,
        unmappedModules: [...unmappedModules].sort(),
    };
};
