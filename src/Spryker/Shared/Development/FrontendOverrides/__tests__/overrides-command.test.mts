import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { INSTALLED_PACKAGES_PATH, REVIEW_DECISIONS_PATH, SAVED_FILES_DIRECTORY } from '../history/saved-state.mts';
import { createTestProject, runComposerHook } from './helpers/test-project.mts';

const OLD_TEMPLATE = '<div class="cart">\n    <span>old title</span>\n</div>\n';
const NEW_TEMPLATE = '<div class="cart">\n    <span>new title</span>\n</div>\n';
const PROJECT_TEMPLATE = '<div class="cart cart--own">\n    <span>old title</span>\n</div>\n';
const PORTED_TEMPLATE = '<div class="cart cart--own">\n    <span>new title</span>\n</div>\n';
const TEMPLATE_PATH = 'views/cart/cart.twig';

describe('the report of a composer update', () => {
    it('lists a copy that misses the core change', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'needs-port' });
    });

    it('compares a module with the core package that has its theme when another package has the module without one', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();
        project.writeFile('vendor/spryker/cart-page/src/Spryker/Yves/CartPage/CartPageConfig.php', '<?php\n');
        project.writeFile(
            'data/cache/Yves/frontend/build-config.json',
            JSON.stringify({ coreNamespaces: ['Spryker', 'SprykerShop'], projectNamespaces: ['Pyz'] }),
        );

        const report = JSON.parse((await project.run('--format=json')).output);

        assert.deepEqual(report.ambiguousModules, {});
        assert.deepEqual(
            report.entries.map((entry: { status: string }) => entry.status),
            ['needs-port'],
        );
    });

    it('closes the entry once the project file holds the core change', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'already-ported' });
    });

    it('closes the entry with a recorded decision until the project file changes', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const [entry] = JSON.parse((await project.run('--format=json')).output).entries;

        project.writeFile(
            REVIEW_DECISIONS_PATH,
            JSON.stringify({
                schemaVersion: 1,
                decisions: [
                    {
                        projectPath: entry.projectPath,
                        change: entry.hunks[0].id,
                        projectFileHash: entry.projectFileHash,
                        decision: 'left-out',
                        note: 'The project keeps its own title.',
                    },
                ],
            }),
        );

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'reviewed' });

        project.writeProject({ [TEMPLATE_PATH]: `${PROJECT_TEMPLATE}<hr>\n` });

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'needs-port' });
    });

    it('counts a decision written twice as used, so recording decisions keeps it', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const [entry] = JSON.parse((await project.run('--format=json')).output).entries;
        const decision = {
            projectPath: entry.projectPath,
            change: entry.hunks[0].id,
            projectFileHash: entry.projectFileHash,
            decision: 'left-out',
            note: 'The project keeps its own title.',
        };

        project.writeFile(REVIEW_DECISIONS_PATH, JSON.stringify({ schemaVersion: 1, decisions: [decision, decision] }));

        const report = JSON.parse((await project.run('--format=json')).output);

        assert.deepEqual(report.unusedReviewDecisions, []);
        assert.equal(report.entries[0].status, 'reviewed');
    });

    it('prints an unused decision without the terminal sequences and invisible characters written into it', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const [entry] = JSON.parse((await project.run('--format=json')).output).entries;

        project.writeFile(
            REVIEW_DECISIONS_PATH,
            JSON.stringify({
                schemaVersion: 1,
                decisions: [
                    {
                        projectPath: `${entry.projectPath}\u202Etxt.exe`,
                        change: 'stale\u001B[2Jchange\u200B',
                        projectFileHash: entry.projectFileHash,
                        decision: 'left-out',
                        note: 'The project keeps its own title.',
                    },
                ],
            }),
        );

        const { output } = await project.run('--verbose');

        assert.match(output, /stalechange/);
        assert.doesNotMatch(output, /[\u001B\u200B\u202E]/);
    });

    it('prints a core diff line without its terminal sequences, names its invisible characters, and keeps its tabs', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({
            [TEMPLATE_PATH]: '<div class="cart">\n\t<span>new\u001B[2J title\u202E</span>\n</div>\n',
        });
        project.update();

        const { output } = await project.run('cart.twig');

        assert.match(output, /\+\t<span>new title<U\+202E><\/span>/);
        assert.doesNotMatch(output, /[\u001B\u202E]/);
    });

    it('does not close a change of the next update with the decision on the same change in another place', async (context) => {
        const describeSection = (name: string, text: string): string =>
            `<section id="${name}">\n<div>\n<label>\n<span>\n${text}\n</span>\n</label>\n</div>\n</section>\n`;
        const project = createTestProject(context, {
            [TEMPLATE_PATH]: describeSection('billing', 'old') + describeSection('shipping', 'old'),
        });

        project.writeProject({
            [TEMPLATE_PATH]: describeSection('billing', 'old') + describeSection('shipping', 'old'),
        });
        project.releaseCore({
            [TEMPLATE_PATH]: describeSection('billing', 'new') + describeSection('shipping', 'old'),
        });
        project.update();

        const [entry] = JSON.parse((await project.run('--format=json')).output).entries;

        project.writeFile(
            REVIEW_DECISIONS_PATH,
            JSON.stringify({
                schemaVersion: 1,
                decisions: [
                    {
                        projectPath: entry.projectPath,
                        change: entry.hunks[0].id,
                        projectFileHash: entry.projectFileHash,
                        decision: 'left-out',
                        note: 'The project keeps the old billing text.',
                    },
                ],
            }),
        );
        project.releaseCore({
            [TEMPLATE_PATH]: describeSection('billing', 'new') + describeSection('shipping', 'new'),
        });
        project.update();

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'needs-port' });
    });

    it('says in the summary that a new project file has nothing to compare with', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();
        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });

        assert.match(
            (await project.run()).output,
            /New files\s+1\s+project file or its core file did not exist before the update, so there is nothing to compare/,
        );
    });
});

describe('the report of an update with the override at hand', () => {
    const createUpdatedProject = (context: TestContext) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        return project;
    };

    it('says that the project removed its override', async (context) => {
        const project = createUpdatedProject(context);

        project.writeProject({ [TEMPLATE_PATH]: null });

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'override-removed' });
    });

    it('gives the same report on a second run', async (context) => {
        const project = createUpdatedProject(context);
        const firstReport = (await project.run('--format=json')).output;

        assert.equal((await project.run('--format=json')).output, firstReport);
    });
});

describe('the report of a project template that extends a core template', () => {
    const EXTENDS_READING_STUB = `#!/usr/bin/env node
let request = '';
process.stdin.on('data', (chunk) => (request += chunk)).on('end', () => {
    const templates = JSON.parse(request).templates.map(({ id, source }) => {
        const extended = /{%\\s*extends\\s+'([^']+)'/.exec(source)?.[1] ?? null;

        return {
            id,
            extendsTemplate: extended,
            extendsNamespace: extended === null ? null : extended.replace(/^@/, '').split(':')[0],
            blocks: [],
            assignments: [],
            error: null,
        };
    });
    process.stdout.write(JSON.stringify({ schemaVersion: 1, templates }));
});
`;
    const readExtendingEntry = async (context: TestContext, extendedTemplate: string) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        writeFileSync(project.phpPath, EXTENDS_READING_STUB);
        project.writeProject({
            [TEMPLATE_PATH]: `{% extends '${extendedTemplate}' %}\n\n{% block title %}own title{% endblock %}\n`,
        });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const [entry] = JSON.parse((await project.run('--format=json')).output).entries as {
            kind: string;
            status: string;
            warnings: string[];
        }[];

        return entry;
    };

    it('lets a core change outside the replaced blocks arrive', async (context) => {
        const entry = await readExtendingEntry(context, '@SprykerShop:CartPage/views/cart/cart.twig');

        assert.deepEqual(
            { kind: entry.kind, status: entry.status, warnings: entry.warnings },
            { kind: 'extends', status: 'arrives', warnings: [] },
        );
    });

    it('judges a template that extends another core template as a full copy and says why', async (context) => {
        const entry = await readExtendingEntry(context, '@SprykerShop:CartPage/views/other/other.twig');

        assert.equal(entry.kind, 'full-copy');
        assert.match(
            entry.warnings.join('\n'),
            /extends "@SprykerShop:CartPage\/views\/other\/other\.twig", which is not the core template .*views\/cart\/cart\.twig/,
        );
    });
});

describe('the merge hint of a copy that misses the core change', () => {
    const describeLines = (lines: Record<number, string>): string =>
        `${Array.from({ length: 9 }, (_, index) => lines[index] ?? `<p>line ${index}</p>`).join('\n')}\n`;
    const readMergesCleanly = async (context: TestContext, projectLines: Record<number, string>) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: describeLines({}) });

        project.writeProject({ [TEMPLATE_PATH]: describeLines(projectLines) });
        project.releaseCore({ [TEMPLATE_PATH]: describeLines({ 4: '<p>line four</p>' }) });
        project.update();

        const [entry] = JSON.parse((await project.run('--format=json')).output).entries;

        return { status: entry.status, mergesCleanly: entry.mergesCleanly };
    };

    it('says the core change merges cleanly when the project changed a distant line', async (context) => {
        assert.deepEqual(await readMergesCleanly(context, { 0: '<p>own first line</p>' }), {
            status: 'needs-port',
            mergesCleanly: true,
        });
    });

    it('says the core change does not merge cleanly when the project changed the line next to it', async (context) => {
        assert.deepEqual(await readMergesCleanly(context, { 3: '<p>own line</p>' }), {
            status: 'needs-port',
            mergesCleanly: false,
        });
    });
});

describe('the report of a project whose input is broken', () => {
    const BUILD_CONFIGURATION_PATH = 'data/cache/Yves/frontend/build-config.json';
    const SAVED_INSTALLED_PACKAGES_PATH = `${SAVED_FILES_DIRECTORY}/${INSTALLED_PACKAGES_PATH}`;
    const DROPPED_STATE_ADVICE =
        'The report dropped that state\\. Run composer install before the next composer update';
    const BROKEN_INPUTS: Record<string, { files: Record<string, string>; argumentList: string[]; reason: RegExp }> = {
        'saved installed.json that is not JSON': {
            files: { [SAVED_INSTALLED_PACKAGES_PATH]: '{"packages": [' },
            argumentList: [],
            reason: new RegExp(
                `before/vendor/composer/installed\\.json is not valid JSON \\(.+\\)\\. ${DROPPED_STATE_ADVICE}`,
            ),
        },
        'saved installed.json that is not an object': {
            files: { [SAVED_INSTALLED_PACKAGES_PATH]: '[]' },
            argumentList: [],
            reason: new RegExp(`installed\\.json is not a JSON object\\. ${DROPPED_STATE_ADVICE}`),
        },
        'packages section that is not a list': {
            files: { [SAVED_INSTALLED_PACKAGES_PATH]: '{"packages": {"a": 1}}' },
            argumentList: [],
            reason: new RegExp(
                `installed\\.json has a "packages" section that is not a list\\. ${DROPPED_STATE_ADVICE}`,
            ),
        },
        'package entry without a name': {
            files: { [SAVED_INSTALLED_PACKAGES_PATH]: '{"packages": [{"version": "1.0.0"}]}' },
            argumentList: [],
            reason: new RegExp(
                `installed\\.json, section "packages", package entry 0 has no string "name"\\. ${DROPPED_STATE_ADVICE}`,
            ),
        },
        'Yves namespace configuration that is not JSON': {
            files: { 'config/Yves/frontend-build-config.json': '{' },
            argumentList: [],
            reason: /frontend-build-config\.json cannot be read as JSON \(.+\), so the report does not know the code buckets of the project\. The Yves build reads the same file: fix it/,
        },
        'build configuration without the namespace lists': {
            files: { [BUILD_CONFIGURATION_PATH]: '{"coreNamespaces": 5}' },
            argumentList: [],
            reason: /build-config\.json is not a JSON object with the lists "coreNamespaces" and "projectNamespaces"\. Run "vendor\/bin\/console frontend:yves:build"/,
        },
    };

    for (const [name, { files, argumentList, reason }] of Object.entries(BROKEN_INPUTS)) {
        it(`refuses a ${name} and says what to do`, async (context) => {
            const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

            project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
            project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
            project.update();

            for (const [path, content] of Object.entries(files)) {
                project.writeFile(path, content);
            }

            const result = await project.run(...argumentList);

            assert.equal(result.exitCode, 1);
            assert.match(result.errorOutput, reason);
        });
    }

    it('refuses a composer.lock of the project that is not JSON and says what to do', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();
        project.writeFile('composer.lock', '{"packages": [');
        runComposerHook(project.root, 'post-update-cmd');

        const result = await project.run();

        assert.equal(result.exitCode, 1);
        assert.match(
            result.errorOutput,
            /project\/composer\.lock is not valid JSON \(.+\)\. Regenerate it with composer update --lock/,
        );
    });

    it('names a project file it cannot read and what to do', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });
        const projectFilePath = join(project.root, 'src/Pyz/Yves/CartPage/Theme/default', TEMPLATE_PATH);

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();
        chmodSync(projectFilePath, 0o000);

        const result = await project.run();

        assert.equal(result.exitCode, 1);
        assert.match(
            result.errorOutput,
            /EACCES.*cart\.twig.*Make .*cart\.twig readable for the user that runs the report/,
        );
    });

    it('refuses a missing build configuration and names the command that writes it', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.update();
        rmSync(join(project.root, BUILD_CONFIGURATION_PATH));

        const result = await project.run();

        assert.equal(result.exitCode, 1);
        assert.match(
            result.errorOutput,
            /build-config\.json does not exist\..*Run "vendor\/bin\/console frontend:yves:build"/s,
        );
    });
});

describe('the report of a project with a code bucket and its own theme', () => {
    const BUILD_CONFIGURATION_PATH = 'data/cache/Yves/frontend/build-config.json';
    const readUpdatedEntries = async (
        context: TestContext,
        buildConfiguration: Record<string, unknown>,
        projectPaths: string[],
        otherFiles: Record<string, string> = {},
    ): Promise<string[][]> => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeFile(
            BUILD_CONFIGURATION_PATH,
            JSON.stringify({ coreNamespaces: ['SprykerShop'], projectNamespaces: ['Pyz'], ...buildConfiguration }),
        );

        for (const path of projectPaths) {
            project.writeFile(path, PROJECT_TEMPLATE);
        }

        for (const [path, content] of Object.entries(otherFiles)) {
            project.writeFile(path, content);
        }

        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const { entries } = JSON.parse((await project.run('--format=json')).output) as {
            entries: { projectPath: string; corePath: string; status: string }[];
        };

        return entries.map(({ projectPath, corePath, status }) => [projectPath, corePath, status]);
    };

    it('compares the module directories of every code bucket of the Yves build with the core module', async (context) => {
        const projectPaths = ['DE', 'AT'].map(
            (codeBucket) => `src/Pyz/Yves/CartPage${codeBucket}/Theme/default/${TEMPLATE_PATH}`,
        );
        const namespaceConfiguration = {
            namespaces: [{ codeBucket: 'DE' }, { codeBucket: 'AT' }, { codeBucket: '' }],
        };

        assert.deepEqual(
            await readUpdatedEntries(context, {}, projectPaths, {
                'config/Yves/frontend-build-config.json': JSON.stringify(namespaceConfiguration),
            }),
            projectPaths
                .sort()
                .map((projectPath) => [
                    projectPath,
                    `src/SprykerShop/Yves/CartPage/Theme/default/${TEMPLATE_PATH}`,
                    'needs-port',
                ]),
        );
    });

    it('compares a file of the theme of the build with the default theme of core, and skips other themes', async (context) => {
        const themePath = `src/Pyz/Yves/CartPage/Theme/b2b/${TEMPLATE_PATH}`;
        const otherThemePath = `src/Pyz/Yves/CartPage/Theme/other/${TEMPLATE_PATH}`;

        assert.deepEqual(await readUpdatedEntries(context, { theme: 'b2b' }, [themePath, otherThemePath]), [
            [themePath, `src/SprykerShop/Yves/CartPage/Theme/default/${TEMPLATE_PATH}`, 'needs-port'],
        ]);
    });
});

describe('the report of a project whose installed packages do not match its lock', () => {
    const createUpdatedProject = (context: TestContext) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        return project;
    };
    const describeInstalledPackage = (reference: string): string =>
        JSON.stringify({
            packages: [
                { name: 'spryker-shop/cart-page', version: '1.9.0', source: { type: 'git', url: '', reference } },
            ],
        });

    it('refuses a vendor directory that composer did not install from composer.lock', async (context) => {
        const project = createUpdatedProject(context);

        project.writeFile(INSTALLED_PACKAGES_PATH, describeInstalledPackage('f'.repeat(40)));

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(
            errorOutput,
            /spryker-shop\/cart-page is locked at 1\.2\.0 \(0000000\) and installed at 1\.9\.0 \(fffffff\)/,
        );
        assert.match(errorOutput, /Run composer install/);
    });

    it('compares the core files installed before the update when composer.lock changed without composer install before it', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });
        const installedPackages = readFileSync(join(project.root, INSTALLED_PACKAGES_PATH), 'utf8');

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.updateWithoutHook();
        project.writeFile(
            'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme/default/views/cart/cart.twig',
            OLD_TEMPLATE,
        );
        project.writeFile(INSTALLED_PACKAGES_PATH, installedPackages);
        runComposerHook(project.root, 'pre-update-cmd');
        project.updateWithoutHook();
        runComposerHook(project.root, 'post-update-cmd');

        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'needs-port' });
    });

    it('drops a saved state whose installed packages cannot be read, and says so on the next run', async (context) => {
        const project = createUpdatedProject(context);

        project.writeFile(`${SAVED_FILES_DIRECTORY}/${INSTALLED_PACKAGES_PATH}`, '{');

        const first = await project.run();
        const second = await project.run();

        assert.equal(first.exitCode, 1);
        assert.match(
            first.errorOutput,
            /The report dropped that state\. Run composer install before the next composer update/,
        );
        assert.equal(existsSync(join(project.root, SAVED_FILES_DIRECTORY, '.complete')), false);
        assert.match(
            second.errorOutput,
            /The report dropped the state saved in \S+ because its vendor\/composer\/installed\.json could not be read/,
        );
    });
});

describe('the report of a module that moved to another core package', () => {
    it('compares the module with the package that held it before the update and names both packages', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });
        const movedPackage = {
            name: 'spryker-shop/cart-page-next',
            version: '2.0.0',
            source: { type: 'git', url: '', reference: 'a'.repeat(40) },
        };

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        runComposerHook(project.root, 'pre-update-cmd');
        project.writeFile(
            'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme/default/views/cart/cart.twig',
            NEW_TEMPLATE,
        );
        renameSync(
            join(project.root, 'vendor/spryker-shop/cart-page'),
            join(project.root, 'vendor/spryker-shop/cart-page-next'),
        );
        writeFileSync(project.lockPath, JSON.stringify({ packages: [movedPackage] }));
        project.writeFile(INSTALLED_PACKAGES_PATH, JSON.stringify({ packages: [movedPackage] }));
        runComposerHook(project.root, 'post-update-cmd');

        const report = JSON.parse((await project.run('--format=json')).output);

        assert.deepEqual(
            report.entries.map((entry: { status: string; previousPackage: string | null; package: string }) => [
                entry.status,
                entry.previousPackage,
                entry.package,
            ]),
            [['needs-port', 'spryker-shop/cart-page', 'spryker-shop/cart-page-next']],
        );
    });
});

describe('the report of a core file that is a symbolic link', () => {
    it('refuses a core file that leads outside its package', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });
        const coreFilePath = join(
            project.root,
            'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme/default',
            TEMPLATE_PATH,
        );

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();
        project.writeFile('outside.twig', NEW_TEMPLATE);
        rmSync(coreFilePath);
        symlinkSync(join(project.root, 'outside.twig'), coreFilePath);

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(errorOutput, /cart\.twig leads to \S+outside\.twig, outside the package directory/);
    });

    it('refuses a core file that led outside its package when the update started', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });
        const coreFilePath = join(
            project.root,
            'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme/default',
            TEMPLATE_PATH,
        );

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.writeFile('outside.twig', OLD_TEMPLATE);
        rmSync(coreFilePath);
        symlinkSync(join(project.root, 'outside.twig'), coreFilePath);
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(
            errorOutput,
            /data\/frontend-overrides\/before\/\S+cart\.twig leads to \S+outside\.twig, outside the package directory/,
        );
    });
});

describe('the report of a project whose namespace is not Pyz', () => {
    const CORE_TEMPLATE_PATH = 'views/cart/total.twig';
    const projectPath = (namespace: string, path: string): string =>
        `src/${namespace}/Yves/CartPage/Theme/default/${path}`;

    const createProject = (context: TestContext, projectNamespaces: string[]) => {
        const project = createTestProject(context, {
            [TEMPLATE_PATH]: OLD_TEMPLATE,
            [CORE_TEMPLATE_PATH]: OLD_TEMPLATE,
        });

        project.writeFile(
            'data/cache/Yves/frontend/build-config.json',
            JSON.stringify({ coreNamespaces: ['SprykerShop'], projectNamespaces }),
        );

        return project;
    };

    const readEntries = async (project: ReturnType<typeof createProject>): Promise<[string, string][]> =>
        (JSON.parse((await project.run('--format=json')).output).entries as { projectPath: string; status: string }[])
            .map(({ projectPath, status }): [string, string] => [projectPath, status])
            .sort();

    it('compares the overrides of that namespace', async (context) => {
        const project = createProject(context, ['Acme']);

        project.writeFile(projectPath('Acme', TEMPLATE_PATH), PROJECT_TEMPLATE);
        project.writeFile(projectPath('Pyz', CORE_TEMPLATE_PATH), PROJECT_TEMPLATE);
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE, [CORE_TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        assert.deepEqual(await readEntries(project), [[projectPath('Acme', TEMPLATE_PATH), 'needs-port']]);
    });

    it('compares the overrides of every project namespace', async (context) => {
        const project = createProject(context, ['Acme', 'Pyz']);

        project.writeFile(projectPath('Acme', TEMPLATE_PATH), PROJECT_TEMPLATE);
        project.writeFile(projectPath('Pyz', CORE_TEMPLATE_PATH), PROJECT_TEMPLATE);
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE, [CORE_TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        assert.deepEqual(await readEntries(project), [
            [projectPath('Acme', TEMPLATE_PATH), 'needs-port'],
            [projectPath('Pyz', CORE_TEMPLATE_PATH), 'needs-port'],
        ]);
    });
});
