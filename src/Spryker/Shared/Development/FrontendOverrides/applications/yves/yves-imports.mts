import type { OverrideEntry } from '../../scan/override-types.mts';
import type { ImportedFile } from '../override-application.mts';
import { YVES_LAYERS, parseYvesCoreFilePath } from './yves-layout.mts';

const SHARED_IMPORT_PREFIX = '@shared/';
const SCRIPT_EXTENSION_PATTERN = /\.ts$/;

const dasherize = (moduleName: string): string => moduleName.replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase();

export const resolveYvesImportedFile = (specifier: string, entry: OverrideEntry): ImportedFile => {
    const relativePath = parseYvesCoreFilePath(entry.corePath)?.relativePath.replace(SCRIPT_EXTENSION_PATTERN, '');
    const requestedPath = specifier.replace(SCRIPT_EXTENSION_PATTERN, '');

    if (entry.layer === YVES_LAYERS.yves && requestedPath === `${entry.moduleName}/${relativePath}`) {
        return 'core-file';
    }

    return entry.layer === YVES_LAYERS.shared &&
        requestedPath === `${SHARED_IMPORT_PREFIX}${dasherize(entry.moduleName)}/${relativePath}`
        ? 'project-file'
        : 'other-file';
};
