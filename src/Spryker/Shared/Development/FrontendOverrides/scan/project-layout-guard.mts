import { InvalidInputError, UnsupportedProjectLayoutError } from '../errors.mts';
import { findDirectories } from './directory-finder.mts';
import type { ModulePackageMap } from './module-package-map.mts';
import type { OverrideConfiguration } from './override-configuration.mts';
import { SOURCE_DIRECTORY } from './override-types.mts';

const MODULE_SEGMENT_INDEX = 2;

export const assertCoreModulesAreInstalledPackages = async (configuration: OverrideConfiguration): Promise<void> => {
    for (const coreNamespace of configuration.coreNamespaces) {
        const modules = await findDirectories(
            `${SOURCE_DIRECTORY}/${coreNamespace}/*/${SOURCE_DIRECTORY}/${coreNamespace}`,
            configuration.projectRoot,
        );

        if (modules.length > 0) {
            const moduleName = modules[0].split('/')[MODULE_SEGMENT_INDEX];

            throw new UnsupportedProjectLayoutError(
                `The project at ${configuration.projectRoot} keeps core modules in its own source tree (for example ` +
                    `${SOURCE_DIRECTORY}/${coreNamespace}/${moduleName}/${SOURCE_DIRECTORY}/${coreNamespace}). ` +
                    `Core modules have no composer.lock entry there, so the report cannot compare their versions. ` +
                    `Run the command in a project that installs the Spryker modules with composer.`,
            );
        }
    }
};

export const assertCoreModulesAreFound = (
    configuration: OverrideConfiguration,
    modulePackageMap: ModulePackageMap,
): void => {
    if (modulePackageMap.size === 0) {
        throw new InvalidInputError(
            `No core module of ${configuration.coreNamespaces.join(', ')} was found in ${configuration.vendorDirectory}, ` +
                `so no project override can be compared and the report would wrongly find nothing to port. ` +
                `Run composer install in the project, then run the report again.`,
        );
    }
};
