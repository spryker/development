import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import type { TestContext } from 'node:test';
import { yvesApplication } from '../../applications/yves/yves-application.mts';
import {
    INSTALLED_PACKAGES_PATH,
    SAVE_STATE_HOOK_COMMANDS,
    type ComposerHookEvent,
} from '../../history/saved-state.mts';
import { runOverridesCommand, type OverridesCommandResult } from '../../overrides-command.mts';

const PACKAGE_NAME = 'spryker-shop/cart-page';
const CORE_THEME_PATH = 'src/SprykerShop/Yves/CartPage/Theme/default';
const PROJECT_THEME_PATH = 'src/Pyz/Yves/CartPage/Theme/default';
const EXECUTABLE_MODE = 0o755;
const REFERENCE_LENGTH = 40;
const TWIG_STRUCTURE_STUB = `#!/usr/bin/env node
let request = '';
process.stdin.on('data', (chunk) => (request += chunk)).on('end', () => {
    const templates = JSON.parse(request).templates.map(({ id }) => ({
        id, extendsTemplate: null, extendsNamespace: null, blocks: [], assignments: [], error: null,
    }));
    process.stdout.write(JSON.stringify({ schemaVersion: 1, templates }));
});
`;

export type Files = Record<string, string | null>;

export interface TestProject {
    root: string;
    lockPath: string;
    releaseCore(files: Files): void;
    update(): void;
    updateWithoutHook(): void;
    writeProject(files: Files): void;
    writeFile(path: string, content: string): void;
    phpPath: string;
    run(...argumentList: string[]): Promise<OverridesCommandResult>;
    readStatuses(...argumentList: string[]): Promise<Record<string, string>>;
}

export const runComposerHook = (directory: string, name: ComposerHookEvent): void => {
    execFileSync('sh', ['-c', SAVE_STATE_HOOK_COMMANDS[name]], { cwd: directory });
};

export const runComposerScripts = (directory: string, name: ComposerHookEvent): void => {
    const { scripts } = JSON.parse(readFileSync(join(directory, 'composer.json'), 'utf8')) as {
        scripts: Record<ComposerHookEvent, string | string[]>;
    };

    for (const command of [scripts[name]].flat()) {
        execFileSync('sh', ['-c', command], { cwd: directory });
    }
};

export const createTemporaryDirectory = (context: TestContext): string => {
    const directory = realpathSync(mkdtempSync(join(tmpdir(), 'frontend-overrides-test-')));

    context.after(() => rmSync(directory, { recursive: true, force: true }));

    return directory;
};

export const writeFiles = (directory: string, files: Files): void => {
    for (const [path, content] of Object.entries(files)) {
        const filePath = join(directory, path);

        if (content === null) {
            rmSync(filePath);
            continue;
        }

        mkdirSync(dirname(filePath), { recursive: true });
        writeFileSync(filePath, content);
    }
};

const prefixPaths = (prefix: string, files: Files): Files =>
    Object.fromEntries(Object.entries(files).map(([path, content]) => [`${prefix}/${path}`, content]));

export const createTestProject = (context: TestContext, coreFiles: Files): TestProject => {
    const directory = createTemporaryDirectory(context);
    const root = join(directory, 'project');
    const coreDirectory = join(directory, 'core');
    const phpPath = join(directory, 'php');
    const lockPath = join(root, 'composer.lock');
    let version = 0;

    const releaseCore = (files: Files): void => {
        writeFiles(coreDirectory, prefixPaths(CORE_THEME_PATH, files));
        version++;
    };

    const installCore = (): void => {
        const packageDirectory = join(root, 'vendor', PACKAGE_NAME);

        rmSync(packageDirectory, { recursive: true, force: true });
        cpSync(coreDirectory, packageDirectory, { recursive: true });

        const packages = [
            {
                name: PACKAGE_NAME,
                version: `1.${version}.0`,
                source: {
                    type: 'git',
                    url: 'https://example.com/cart-page.git',
                    reference: String(version).padStart(REFERENCE_LENGTH, '0'),
                },
            },
        ];

        writeFileSync(lockPath, JSON.stringify({ packages }));
        writeFiles(root, { [INSTALLED_PACKAGES_PATH]: JSON.stringify({ packages }) });
    };

    const update = (): void => {
        runComposerHook(root, 'pre-update-cmd');
        installCore();
        runComposerHook(root, 'post-update-cmd');
    };

    const run = async (...argumentList: string[]): Promise<OverridesCommandResult> => {
        const executablePath = process.env.PATH;

        process.env.PATH = `${directory}${delimiter}${executablePath}`;

        try {
            return await runOverridesCommand({
                application: yvesApplication,
                argumentList,
                workingDirectory: root,
                isColorEnabled: false,
            });
        } finally {
            process.env.PATH = executablePath;
        }
    };

    writeFiles(directory, {
        'project/data/cache/Yves/frontend/build-config.json': JSON.stringify({
            coreNamespaces: ['SprykerShop'],
            projectNamespaces: ['Pyz'],
        }),
    });
    writeFileSync(phpPath, TWIG_STRUCTURE_STUB, { mode: EXECUTABLE_MODE });
    releaseCore(coreFiles);
    installCore();

    return {
        root,
        lockPath,
        releaseCore,
        update,
        updateWithoutHook: installCore,
        writeProject: (files) => writeFiles(root, prefixPaths(PROJECT_THEME_PATH, files)),
        writeFile: (path, content) => writeFiles(root, { [path]: content }),
        phpPath,
        run,
        readStatuses: async (...argumentList) => {
            const result = await run('--format=json', ...argumentList);

            if (result.exitCode !== 0) {
                throw new Error(result.errorOutput);
            }

            const { entries } = JSON.parse(result.output) as { entries: { projectPath: string; status: string }[] };

            return Object.fromEntries(
                entries.map(({ projectPath, status }) => [projectPath.slice(PROJECT_THEME_PATH.length + 1), status]),
            );
        },
    };
};
