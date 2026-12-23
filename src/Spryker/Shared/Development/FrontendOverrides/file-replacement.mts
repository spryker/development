import { rename, rm, writeFile } from 'node:fs/promises';

export const replaceFile = async (path: string, content: string): Promise<void> => {
    const temporaryPath = `${path}.${process.pid}.tmp`;

    try {
        await writeFile(temporaryPath, content);
        await rename(temporaryPath, path);
    } catch (error) {
        await rm(temporaryPath, { force: true });
        throw error;
    }
};
