import { join, relative } from 'node:path';
import type { OverrideApplication } from '../applications/override-application.mts';
import { createCoreFiles } from './core-files.mts';
import {
    findChangedPackages,
    findInstallationMismatch,
    readInstalledPackages,
    readLockFromWorkingTree,
    type LockedPackage,
    type PackageChange,
} from '../history/lock.mts';
import {
    INSTALLED_PACKAGES_PATH,
    REVIEW_DECISIONS_PATH,
    discardSavedState,
    type SavedState,
} from '../history/saved-state.mts';
import { InvalidInputError } from '../errors.mts';
import { buildModulePackageMap } from './module-package-map.mts';
import { VENDOR_DIRECTORY } from './override-configuration.mts';
import { createOverrideContentReader, type OverrideContentReader } from './override-content-reader.mts';
import { assembleOverrideEntries } from './override-entry-assembler.mts';
import { collectProjectFiles, scanProjectFiles } from './override-scanner.mts';
import type { OverrideEntry } from './override-types.mts';
import { assertCoreModulesAreFound, assertCoreModulesAreInstalledPackages } from './project-layout-guard.mts';
import { createDirectorySnapshot } from '../history/project-snapshot.mts';
import { parseReviewDecisions, type ReviewDecision } from '../analysis/review-decisions.mts';

interface ReadOverrideSpanOptions {
    application: OverrideApplication;
    projectRoot: string;
    savedState: SavedState;
    reportProgress?: (message: string) => void;
}

export interface OverrideSpan {
    application: OverrideApplication;
    from: string;
    changedPackages: PackageChange[];
    coreNamespaces: string[];
    entries: OverrideEntry[];
    ambiguousModules: Record<string, string[]>;
    ambiguousProjectPaths: string[];
    unmappedModules: string[];
    contentReader: OverrideContentReader;
    reviewDecisions: ReviewDecision[];
}

export const assertSupportedProject = async (application: OverrideApplication, projectRoot: string): Promise<void> => {
    await assertCoreModulesAreInstalledPackages(application.openLayout(projectRoot).configuration);
};

const assertVendorMatchesLock = (
    installedPath: string,
    lockedPackages: ReadonlyMap<string, LockedPackage>,
    installedPackages: ReadonlyMap<string, LockedPackage>,
    packageNames: string[],
): void => {
    const mismatch = findInstallationMismatch(lockedPackages, installedPackages, packageNames);

    if (mismatch !== null) {
        throw new InvalidInputError(
            `The installed packages in ${installedPath} do not match composer.lock: ${mismatch}, for example after ` +
                `composer update --lock or --no-install. Run composer install, then run the report again.`,
        );
    }
};

const readSavedInstalledPackages = async (savedState: SavedState): Promise<Map<string, LockedPackage>> => {
    try {
        return await readInstalledPackages(
            join(savedState.filesDirectory, INSTALLED_PACKAGES_PATH),
            'The report dropped that state. Run composer install before the next composer update, which saves a new state.',
        );
    } catch (error) {
        await discardSavedState(savedState);
        throw error;
    }
};

export const readOverrideSpan = async (options: ReadOverrideSpanOptions): Promise<OverrideSpan> => {
    const { application, projectRoot, savedState } = options;
    const reportProgress = options.reportProgress ?? (() => undefined);
    const layout = application.openLayout(projectRoot);
    const { configuration } = layout;

    await assertCoreModulesAreInstalledPackages(configuration);

    reportProgress('reading the packages installed before and after the update');

    const packagesFrom = await readSavedInstalledPackages(savedState);
    const snapshotFrom = createDirectorySnapshot(savedState.filesDirectory);
    const snapshotTo = createDirectorySnapshot(projectRoot);
    const savedVendorDirectory = join(savedState.filesDirectory, VENDOR_DIRECTORY);
    const coreFiles = createCoreFiles(configuration.vendorDirectory, savedVendorDirectory);
    const modulePackageMap = await buildModulePackageMap(layout, application.layers);
    const modulePackageMapFrom = await buildModulePackageMap(layout, application.layers, savedVendorDirectory);

    assertCoreModulesAreFound(configuration, modulePackageMap);

    const installedPath = join(projectRoot, INSTALLED_PACKAGES_PATH);
    const packagesTo = await readInstalledPackages(installedPath, 'Run composer install, then run the report again.');
    const changedPackages = findChangedPackages(packagesFrom, packagesTo);
    const changedPackageNames = new Set(changedPackages.map((change) => change.name));

    const comparedPackageNames = new Set(
        [...modulePackageMap.values(), ...modulePackageMapFrom.values()].flat().map(({ packageName }) => packageName),
    );

    assertVendorMatchesLock(installedPath, await readLockFromWorkingTree(projectRoot), packagesTo, [
        ...comparedPackageNames,
    ]);

    reportProgress('matching project overrides to core files');

    const scanFrom = await scanProjectFiles(
        layout,
        modulePackageMapFrom,
        coreFiles,
        await collectProjectFiles(layout, modulePackageMapFrom, snapshotFrom),
        'from',
        changedPackageNames,
    );
    const scanTo = await scanProjectFiles(
        layout,
        modulePackageMap,
        coreFiles,
        await collectProjectFiles(layout, modulePackageMap, snapshotTo),
        'to',
        changedPackageNames,
    );

    return {
        application,
        from: relative(projectRoot, savedState.filesDirectory),
        changedPackages,
        coreNamespaces: configuration.coreNamespaces,
        entries: assembleOverrideEntries(scanFrom, scanTo, packagesFrom, packagesTo, changedPackageNames),
        ambiguousModules: { ...scanFrom.ambiguousModules, ...scanTo.ambiguousModules },
        ambiguousProjectPaths: [...new Set([...scanFrom.ambiguousProjectPaths, ...scanTo.ambiguousProjectPaths])],
        unmappedModules: scanTo.unmappedModules,
        contentReader: createOverrideContentReader({ from: snapshotFrom, to: snapshotTo }, coreFiles),
        reviewDecisions: parseReviewDecisions(await snapshotTo.readFile(REVIEW_DECISIONS_PATH)),
    };
};
