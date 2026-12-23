import { glob } from 'tinyglobby';

const TRAILING_SEPARATOR_PATTERN = /\/$/;

export const findDirectories = async (pattern: string, parentDirectory: string): Promise<string[]> => {
    const directories = await glob(pattern, {
        cwd: parentDirectory,
        onlyDirectories: true,
        expandDirectories: false,
    });

    return directories.map((directory) => directory.replace(TRAILING_SEPARATOR_PATTERN, '')).sort();
};
