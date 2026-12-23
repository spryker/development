import type { LockedPackage } from '../history/lock.mts';

export const SOURCE_DIRECTORY = 'src';

export const THEME_DIRECTORY_NAME = 'Theme';
export const OVERRIDE_FILE_EXTENSIONS = ['twig', 'scss', 'ts'] as const;
const OVERRIDE_SIDES = ['from', 'to'] as const;

export type OverrideKind = (typeof OVERRIDE_FILE_EXTENSIONS)[number];
export type OverrideSide = (typeof OVERRIDE_SIDES)[number];

export interface PointOverride {
    projectPath: string;
    corePath: string;
    packageName: string;
    moduleName: string;
    layer: string;
    kind: OverrideKind;
}

export interface PointScan {
    overrides: PointOverride[];
    ambiguousModules: Record<string, string[]>;
    ambiguousProjectPaths: string[];
    unmappedModules: string[];
}

export interface CoreFileLocation {
    packageName: string;
    corePath: string;
    isPackageChanged: boolean;
}

export interface OverrideEntry {
    projectPath: string;
    corePath: string;
    packageName: string;
    coreFrom: CoreFileLocation;
    moduleName: string;
    layer: string;
    kind: OverrideKind;
    existsAt: Record<OverrideSide, boolean>;
    packages: Record<OverrideSide, LockedPackage | null>;
    isPackageChanged: boolean;
}
