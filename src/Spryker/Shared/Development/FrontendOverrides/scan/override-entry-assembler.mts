import type { LockedPackage } from '../history/lock.mts';
import type { OverrideEntry, PointOverride, PointScan } from './override-types.mts';

const indexByProjectPath = (scan: PointScan): Map<string, PointOverride> =>
    new Map(scan.overrides.map((override) => [override.projectPath, override]));

export const assembleOverrideEntries = (
    scanFrom: PointScan,
    scanTo: PointScan,
    packagesFrom: ReadonlyMap<string, LockedPackage>,
    packagesTo: ReadonlyMap<string, LockedPackage>,
    changedPackageNames: ReadonlySet<string>,
): OverrideEntry[] => {
    const overridesFrom = indexByProjectPath(scanFrom);
    const overridesTo = indexByProjectPath(scanTo);
    const projectPaths = [...new Set([...overridesFrom.keys(), ...overridesTo.keys()])].sort();

    return projectPaths.map((projectPath) => {
        const overrideFrom = overridesFrom.get(projectPath) ?? null;
        const overrideTo = overridesTo.get(projectPath) ?? null;
        const reference = (overrideTo ?? overrideFrom)!;
        const referenceFrom = overrideFrom ?? reference;

        return {
            projectPath,
            corePath: reference.corePath,
            packageName: reference.packageName,
            coreFrom: {
                packageName: referenceFrom.packageName,
                corePath: referenceFrom.corePath,
                isPackageChanged: changedPackageNames.has(referenceFrom.packageName),
            },
            moduleName: reference.moduleName,
            layer: reference.layer,
            kind: reference.kind,
            existsAt: { from: overrideFrom !== null, to: overrideTo !== null },
            packages: {
                from: packagesFrom.get(referenceFrom.packageName) ?? null,
                to: packagesTo.get(reference.packageName) ?? null,
            },
            isPackageChanged:
                changedPackageNames.has(reference.packageName) || changedPackageNames.has(referenceFrom.packageName),
        };
    });
};
