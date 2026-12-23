import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { toDisplayText } from '../display-text.mts';
import { LockUnreadableError, describeError } from '../errors.mts';

export const LOCK_FILE_NAME = 'composer.lock';
const PACKAGE_SECTIONS = ['packages', 'packages-dev'];
const REGENERATE_LOCK_ADVICE = 'Regenerate it with composer update --lock.';

export interface LockedPackage {
    name: string;
    version: string;
    reference: string | null;
}

export interface PackageChange {
    name: string;
    from: LockedPackage | null;
    to: LockedPackage | null;
}

const asString = (value: unknown): string | null => (typeof value === 'string' ? value : null);

const createPackage = (entry: unknown, location: string, repairAdvice: string): LockedPackage => {
    const record = typeof entry === 'object' && entry !== null ? (entry as Record<string, unknown>) : {};
    const name = asString(record.name);

    if (name === null) {
        throw new LockUnreadableError(`${location} has no string "name". ${repairAdvice}`);
    }

    const source =
        typeof record.source === 'object' && record.source !== null ? (record.source as Record<string, unknown>) : {};
    const distribution =
        typeof record.dist === 'object' && record.dist !== null ? (record.dist as Record<string, unknown>) : {};

    return {
        name,
        version: toDisplayText(asString(record.version) ?? ''),
        reference: asString(source.reference) ?? asString(distribution.reference),
    };
};

const parseLock = (content: string, description: string, repairAdvice: string): Map<string, LockedPackage> => {
    let lock: unknown;

    try {
        lock = JSON.parse(content);
    } catch (error) {
        const reason = describeError(error);

        throw new LockUnreadableError(`${description} is not valid JSON (${reason}). ${repairAdvice}`);
    }

    if (typeof lock !== 'object' || lock === null || Array.isArray(lock)) {
        throw new LockUnreadableError(`${description} is not a JSON object. ${repairAdvice}`);
    }

    const packages = new Map<string, LockedPackage>();

    for (const section of PACKAGE_SECTIONS) {
        const entries = (lock as Record<string, unknown>)[section] ?? [];

        if (!Array.isArray(entries)) {
            throw new LockUnreadableError(
                `${description} has a "${section}" section that is not a list. ${repairAdvice}`,
            );
        }

        entries.forEach((entry, index) => {
            const lockedPackage = createPackage(
                entry,
                `${description}, section "${section}", package entry ${index}`,
                repairAdvice,
            );

            packages.set(lockedPackage.name, lockedPackage);
        });
    }

    return packages;
};

const readLockFile = async (
    path: string,
    readAdvice: string,
    repairAdvice: string,
): Promise<Map<string, LockedPackage>> => {
    let content: string;

    try {
        content = await readFile(path, 'utf8');
    } catch (error) {
        throw new LockUnreadableError(`${path} cannot be read (${describeError(error)}). ${readAdvice}`);
    }

    return parseLock(content, path, repairAdvice);
};

export const readLockFromWorkingTree = (projectRoot: string): Promise<Map<string, LockedPackage>> =>
    readLockFile(join(projectRoot, LOCK_FILE_NAME), 'Run the command in the project root.', REGENERATE_LOCK_ADVICE);

export const readInstalledPackages = (path: string, advice: string): Promise<Map<string, LockedPackage>> =>
    readLockFile(path, advice, advice);

const isSameRevision = (first: LockedPackage, second: LockedPackage): boolean =>
    first.reference !== null && second.reference !== null
        ? first.reference === second.reference
        : first.version === second.version;

export const findChangedPackages = (
    packagesFrom: ReadonlyMap<string, LockedPackage>,
    packagesTo: ReadonlyMap<string, LockedPackage>,
): PackageChange[] =>
    [...new Set([...packagesFrom.keys(), ...packagesTo.keys()])]
        .sort()
        .map((name) => ({ name, from: packagesFrom.get(name) ?? null, to: packagesTo.get(name) ?? null }))
        .filter(({ from, to }) => from === null || to === null || !isSameRevision(from, to));

const REFERENCE_PREFIX_LENGTH = 7;

const describeInstalledVersion = (lockedPackage: LockedPackage | undefined): string =>
    lockedPackage === undefined
        ? 'not installed'
        : `${lockedPackage.version}${lockedPackage.reference === null ? '' : ` (${lockedPackage.reference.slice(0, REFERENCE_PREFIX_LENGTH)})`}`;

export const findInstallationMismatch = (
    lockedPackages: ReadonlyMap<string, LockedPackage>,
    installedPackages: ReadonlyMap<string, LockedPackage>,
    packageNames: Iterable<string>,
): string | null => {
    for (const name of packageNames) {
        const locked = lockedPackages.get(name);
        const installed = installedPackages.get(name);

        if (locked === undefined && installed === undefined) {
            continue;
        }

        if (locked === undefined || installed === undefined || !isSameRevision(locked, installed)) {
            return (
                `${name} is ${locked === undefined ? 'not locked' : `locked at ${describeInstalledVersion(locked)}`} ` +
                `and ${installed === undefined ? 'not installed' : `installed at ${describeInstalledVersion(installed)}`}`
            );
        }
    }

    return null;
};
