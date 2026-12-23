import type { CoreFiles } from './core-files.mts';
import type { OverrideEntry, OverrideSide } from './override-types.mts';
import type { ProjectSnapshot } from '../history/project-snapshot.mts';

export interface OverrideContentReader {
    readProjectFile(entry: OverrideEntry, side: OverrideSide): Promise<string | null>;
    readCoreFile(entry: OverrideEntry, side: OverrideSide): Promise<string | null>;
}

export const createOverrideContentReader = (
    snapshots: Record<OverrideSide, ProjectSnapshot>,
    coreFiles: CoreFiles,
): OverrideContentReader => ({
    readProjectFile: (entry, side) => snapshots[side].readFile(entry.projectPath),

    readCoreFile: (entry, side) =>
        side === 'from'
            ? coreFiles.read(entry.coreFrom.packageName, entry.coreFrom.corePath, side, entry.coreFrom.isPackageChanged)
            : coreFiles.read(entry.packageName, entry.corePath, side, entry.isPackageChanged),
});
