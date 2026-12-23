import type { OverrideConfiguration } from '../scan/override-configuration.mts';
import type { OverrideEntry, OverrideKind } from '../scan/override-types.mts';

export interface LayerFile {
    layer: string;
    moduleDirectoryName: string;
    relativePath: string;
    kind: OverrideKind;
}

export interface CoreFileName {
    coreNamespace: string;
    moduleName: string;
    relativePath: string;
}

export type ImportedFile = 'core-file' | 'project-file' | 'other-file';

export interface ApplicationLayout {
    configuration: OverrideConfiguration;
    getCoreModulePattern(coreNamespace: string, layer: string): string;
    coreThemeDirectory: string;
    parseProjectFilePath(pathInNamespace: string): LayerFile | null;
    buildCoreFilePath(name: CoreFileName, layer: string): string;
}

export interface OverrideApplication {
    id: string;
    portRules: URL;
    layers: readonly string[];
    openLayout(projectRoot: string): ApplicationLayout;
    parseCoreFilePath(corePath: string): CoreFileName | null;
    resolveImportedFile(specifier: string, entry: OverrideEntry): ImportedFile;
}
