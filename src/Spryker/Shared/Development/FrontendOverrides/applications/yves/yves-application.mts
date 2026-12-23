import type { OverrideApplication } from '../override-application.mts';
import { resolveYvesImportedFile } from './yves-imports.mts';
import { YVES_LAYERS, openYvesLayout, parseYvesCoreFilePath } from './yves-layout.mts';

export const yvesApplication: OverrideApplication = {
    id: 'yves',
    portRules: new URL('port-rules.md', import.meta.url),
    layers: Object.values(YVES_LAYERS),
    openLayout: openYvesLayout,
    parseCoreFilePath: parseYvesCoreFilePath,
    resolveImportedFile: resolveYvesImportedFile,
};
