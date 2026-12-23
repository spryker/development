import type { ApplicationLayout } from '../applications/override-application.mts';
import { findDirectories } from './directory-finder.mts';

export interface CoreModuleLocation {
    packageName: string;
    coreNamespace: string;
}

export type ModulePackageMap = Map<string, CoreModuleLocation[]>;

const PATH_SEPARATOR = '/';
const ORGANIZATION_SEGMENT_INDEX = 0;
const PACKAGE_SEGMENT_INDEX = 1;
const MODULE_SEGMENT_INDEX = 5;

export const buildModuleKey = (layer: string, moduleName: string): string => `${layer}${PATH_SEPARATOR}${moduleName}`;

interface FoundModuleLocation extends CoreModuleLocation {
    hasTheme: boolean;
}

const selectComparedLocations = (locations: FoundModuleLocation[]): CoreModuleLocation[] => {
    const themedLocations = locations.filter((location) => location.hasTheme);
    const comparedLocations = themedLocations.length > 0 || locations.length > 1 ? themedLocations : locations;

    return comparedLocations.map(({ packageName, coreNamespace }) => ({ packageName, coreNamespace }));
};

export const buildModulePackageMap = async (
    layout: ApplicationLayout,
    layers: readonly string[],
    vendorDirectory: string = layout.configuration.vendorDirectory,
): Promise<ModulePackageMap> => {
    const { coreNamespaces } = layout.configuration;
    const foundLocations = new Map<string, FoundModuleLocation[]>();

    for (const coreNamespace of coreNamespaces) {
        for (const layer of layers) {
            const modulePattern = layout.getCoreModulePattern(coreNamespace, layer);
            const directories = await findDirectories(modulePattern, vendorDirectory);
            const themedDirectories = new Set(
                await findDirectories(`${modulePattern}${PATH_SEPARATOR}${layout.coreThemeDirectory}`, vendorDirectory),
            );

            for (const directory of directories) {
                const segments = directory.split(PATH_SEPARATOR);
                const key = buildModuleKey(layer, segments[MODULE_SEGMENT_INDEX]);
                const location = {
                    packageName: `${segments[ORGANIZATION_SEGMENT_INDEX]}/${segments[PACKAGE_SEGMENT_INDEX]}`,
                    coreNamespace,
                    hasTheme: themedDirectories.has(`${directory}${PATH_SEPARATOR}${layout.coreThemeDirectory}`),
                };

                foundLocations.set(key, [...(foundLocations.get(key) ?? []), location]);
            }
        }
    }

    return new Map(
        [...foundLocations]
            .map(([key, locations]): [string, CoreModuleLocation[]] => [key, selectComparedLocations(locations)])
            .filter(([, locations]) => locations.length > 0),
    );
};
