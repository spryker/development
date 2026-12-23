import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
    chmodSync,
    existsSync,
    mkdirSync,
    readFileSync,
    readlinkSync,
    rmSync,
    symlinkSync,
    writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import {
    INSTALLED_PACKAGES_PATH,
    SAVE_STATE_HOOK_COMMANDS,
    SAVED_FILES_DIRECTORY,
    SAVED_LOCK_PATH,
} from '../history/saved-state.mts';
import { createTemporaryDirectory, createTestProject, runComposerHook, writeFiles } from './helpers/test-project.mts';

const TEMPLATE_PATH = 'views/cart/cart.twig';
const OTHER_TEMPLATE_PATH = 'views/cart/total.twig';
const OLD_TEMPLATE = '<div class="cart">\n    <span>old title</span>\n</div>\n';
const NEW_TEMPLATE = '<div class="cart">\n    <span>new title</span>\n</div>\n';
const PROJECT_TEMPLATE = '<div class="cart cart--own">\n    <span>old title</span>\n</div>\n';
const PORTED_TEMPLATE = '<div class="cart cart--own">\n    <span>new title</span>\n</div>\n';

const createProject = (context: TestContext) => {
    const project = createTestProject(context, {
        [TEMPLATE_PATH]: OLD_TEMPLATE,
        [OTHER_TEMPLATE_PATH]: OLD_TEMPLATE,
    });

    project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE, [OTHER_TEMPLATE_PATH]: PROJECT_TEMPLATE });

    return {
        ...project,
        isLockSaved: (): boolean => existsSync(join(project.root, SAVED_LOCK_PATH)),
        updateWithoutHook: (path: string): void => {
            project.releaseCore({ [path]: NEW_TEMPLATE });
            project.updateWithoutHook();
        },
        updateWithHook: (path: string): void => {
            project.releaseCore({ [path]: NEW_TEMPLATE });
            project.update();
        },
    };
};

describe('the composer.lock that the composer hook saves', () => {
    it('is compared with the project now', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);

        const { output } = await project.run();

        assert.match(output, /^Overrides report {2}data\/frontend-overrides\/before -> now/);
        assert.match(output, /To do\s+1\s+file needs a core change/);
        assert.equal(project.isLockSaved(), true);
    });

    it('covers several updates in a row', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.updateWithHook(OTHER_TEMPLATE_PATH);

        assert.deepEqual(await project.readStatuses(), {
            [TEMPLATE_PATH]: 'needs-port',
            [OTHER_TEMPLATE_PATH]: 'needs-port',
        });
    });

    it('is not used when composer.lock changed in another way', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.updateWithoutHook(OTHER_TEMPLATE_PATH);

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(errorOutput, /composer\.lock in \S+ changed after the last composer update without one/);
    });

    it('starts again on the next update when composer.lock changed in another way', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.updateWithoutHook(OTHER_TEMPLATE_PATH);
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });
        project.updateWithHook(OTHER_TEMPLATE_PATH);

        assert.deepEqual(await project.readStatuses(), {});
    });

    it('stays for more runs of the report when nothing is left to port', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });

        assert.match(
            (await project.run()).output,
            /Nothing is left to port: the next composer update starts a new list/,
        );
        assert.deepEqual(await project.readStatuses(), { [TEMPLATE_PATH]: 'already-ported' });
    });

    it('keeps the list open when the update removed the last templates of a module that stays installed', async (context) => {
        const project = createProject(context);

        runComposerHook(project.root, 'pre-update-cmd');
        project.releaseCore({ [TEMPLATE_PATH]: null, [OTHER_TEMPLATE_PATH]: null });
        project.update();
        project.writeFile('vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/CartPageConfig.php', '<?php\n');
        runComposerHook(project.root, 'post-update-cmd');

        assert.deepEqual(await project.readStatuses(), {
            [TEMPLATE_PATH]: 'core-file-removed',
            [OTHER_TEMPLATE_PATH]: 'core-file-removed',
        });
        assert.doesNotMatch((await project.run()).output, /Nothing is left to port/);
        assert.equal(existsSync(join(project.root, 'data/frontend-overrides/finished')), false);
    });

    it('is kept when the project has no file to compare, since the report then knows nothing', async (context) => {
        const project = createProject(context);

        project.writeProject({ [TEMPLATE_PATH]: null, [OTHER_TEMPLATE_PATH]: null });
        project.updateWithHook(TEMPLATE_PATH);

        assert.doesNotMatch((await project.run()).output, /Nothing is left to port/);
        assert.equal(existsSync(join(project.root, 'data/frontend-overrides/finished')), false);
    });

    it('is kept when vendor holds no core module, and the run names the cause', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        rmSync(join(project.root, 'vendor'), { recursive: true });

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(errorOutput, /No core module of SprykerShop was found in \S+vendor/);
        assert.match(errorOutput, /Run composer install/);
        assert.equal(existsSync(join(project.root, 'data/frontend-overrides/finished')), false);
    });

    for (const argumentList of [['--format=json'], ['cart.twig']]) {
        it(`is kept by the next update when a run with ${argumentList[0]} finds work again after the list was finished`, async (context) => {
            const project = createProject(context);

            project.updateWithHook(TEMPLATE_PATH);
            project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });
            await project.run();
            project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
            await project.run(...argumentList);
            project.updateWithHook(OTHER_TEMPLATE_PATH);

            assert.equal(existsSync(join(project.root, 'data/frontend-overrides/finished')), false);
            assert.deepEqual(await project.readStatuses(), {
                [TEMPLATE_PATH]: 'needs-port',
                [OTHER_TEMPLATE_PATH]: 'needs-port',
            });
        });
    }

    it('is replaced by the next update when the report found nothing left to port', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });
        await project.run();
        project.updateWithHook(OTHER_TEMPLATE_PATH);

        assert.deepEqual(await project.readStatuses(), { [OTHER_TEMPLATE_PATH]: 'needs-port' });
    });

    it('is kept by the next update when work appeared again after the list was finished', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });
        await project.run();
        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        await project.run();
        project.updateWithHook(OTHER_TEMPLATE_PATH);

        assert.deepEqual(await project.readStatuses(), {
            [TEMPLATE_PATH]: 'needs-port',
            [OTHER_TEMPLATE_PATH]: 'needs-port',
        });
    });

    it('is kept by the next update after a JSON report or a report of some files', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });
        await project.run('--format=json');
        await project.run('cart.twig');
        project.updateWithHook(OTHER_TEMPLATE_PATH);

        assert.deepEqual(await project.readStatuses(), {
            [TEMPLATE_PATH]: 'already-ported',
            [OTHER_TEMPLATE_PATH]: 'needs-port',
        });
    });

    it('stays while a file still needs the core change', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        await project.run();

        assert.equal(project.isLockSaved(), true);
    });

    it('is refused while the last composer update did not finish', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        runComposerHook(project.root, 'pre-update-cmd');
        project.updateWithoutHook(OTHER_TEMPLATE_PATH);

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(
            errorOutput,
            /The last composer update in \S+ did not finish, or composer\.lock changed after it started/,
        );
        assert.match(errorOutput, /Run composer update; when it finishes, run the report again\./);
    });

    it('asks for a composer update when the packages are still the same', async (context) => {
        const project = createProject(context);

        runComposerHook(project.root, 'pre-update-cmd');

        assert.match((await project.run()).output, /Nothing to compare: .*\nUpdate the packages with composer first/);
    });

    it('does not count a dev package as changed when the project was installed without dev packages', async (context) => {
        const project = createProject(context);
        const lockPath = join(project.root, 'composer.lock');
        const lock = JSON.parse(readFileSync(lockPath, 'utf8'));

        writeFileSync(
            lockPath,
            JSON.stringify({ ...lock, 'packages-dev': [{ name: 'tool/linter', version: '1.0.0' }] }),
        );
        runComposerHook(project.root, 'pre-update-cmd');

        const { output } = await project.run();

        assert.match(output, /0 packages changed/);
        assert.match(output, /Nothing to compare: /);
    });

    it('is asked for with a composer update while none is saved', async (context) => {
        const { exitCode, errorOutput } = await createProject(context).run();

        assert.equal(exitCode, 1);
        assert.match(errorOutput, /No state from before a composer update is saved in \S+data\/frontend-overrides yet/);
        assert.match(errorOutput, /The hook saves the state when the next composer update starts/);
    });
});

describe('the composer hooks', () => {
    const createLockDirectory = (context: TestContext) => {
        const directory = createTemporaryDirectory(context);

        writeFiles(directory, { [INSTALLED_PACKAGES_PATH]: '{"packages":[]}' });

        return {
            directory,
            writeLock: (content: string): void => writeFileSync(join(directory, 'composer.lock'), content),
            readSavedLock: (): string => readFileSync(join(directory, SAVED_LOCK_PATH), 'utf8'),
        };
    };

    it('do nothing in a project without composer.lock', (context) => {
        const directory = createTemporaryDirectory(context);

        runComposerHook(directory, 'pre-update-cmd');
        runComposerHook(directory, 'post-update-cmd');

        assert.equal(existsSync(join(directory, 'data')), false);
    });

    it('keep the copy while the updates follow each other', (context) => {
        const { directory, writeLock, readSavedLock } = createLockDirectory(context);

        writeLock('first');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('second');
        runComposerHook(directory, 'post-update-cmd');
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readSavedLock(), 'first');
    });

    it('keep the copy when an update stopped before the post-update hook', (context) => {
        const { directory, writeLock, readSavedLock } = createLockDirectory(context);

        writeLock('first');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('second');
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readSavedLock(), 'first');
    });

    it('keep the copy when a later update stopped before the post-update hook, also when it is run again', (context) => {
        const { directory, writeLock, readSavedLock } = createLockDirectory(context);

        writeLock('first');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('second');
        runComposerHook(directory, 'post-update-cmd');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('third');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('fourth');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('fifth');
        runComposerHook(directory, 'post-update-cmd');
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readSavedLock(), 'first');
    });

    it('save a new copy when composer.lock changed in another way after a finished update', (context) => {
        const { directory, writeLock, readSavedLock } = createLockDirectory(context);

        writeLock('first');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('second');
        runComposerHook(directory, 'post-update-cmd');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('third');
        runComposerHook(directory, 'post-update-cmd');
        writeLock('branch');
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readSavedLock(), 'branch');
    });

    it('save a new copy when composer.lock changed in another way', (context) => {
        const { directory, writeLock, readSavedLock } = createLockDirectory(context);

        writeLock('first');
        runComposerHook(directory, 'pre-update-cmd');
        writeLock('second');
        runComposerHook(directory, 'post-update-cmd');
        writeLock('third');
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readSavedLock(), 'third');
    });
});

describe('the state that the composer hook saves before an update', () => {
    const CORE_THEME_FILE = 'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme/default/cart.twig';
    const PROJECT_THEME_FILE = 'src/Pyz/Yves/CartPage/Theme/default/cart.twig';
    const FILES_OUTSIDE_THEME = [
        'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/CartPageConfig.php',
        'vendor/spryker/gui/src/Spryker/Zed/Gui/Presentation/layout.twig',
        'src/Pyz/Zed/Cart/Presentation/cart.twig',
    ];

    it('holds the Theme directories of vendor and of the project, and nothing else', (context) => {
        const directory = createTemporaryDirectory(context);
        const savedPath = (path: string): string => join(directory, SAVED_FILES_DIRECTORY, path);

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            [CORE_THEME_FILE]: 'core',
            [PROJECT_THEME_FILE]: 'project',
            ...Object.fromEntries(FILES_OUTSIDE_THEME.map((path) => [path, 'outside'])),
        });
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readFileSync(savedPath(CORE_THEME_FILE), 'utf8'), 'core');
        assert.equal(readFileSync(savedPath(PROJECT_THEME_FILE), 'utf8'), 'project');
        assert.deepEqual(
            FILES_OUTSIDE_THEME.filter((path) => existsSync(savedPath(path))),
            [],
        );
        assert.equal(existsSync(savedPath('.complete')), true);
    });

    it('holds the files of a vendor package that is a symbolic link', (context) => {
        const directory = createTemporaryDirectory(context);
        const packagePath = 'vendor/spryker-shop/cart-page';
        const themeFilePath = 'src/SprykerShop/Yves/CartPage/Theme/default/cart.twig';

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            [`packages/cart-page/${themeFilePath}`]: 'linked core',
        });
        mkdirSync(join(directory, 'vendor/spryker-shop'), { recursive: true });
        symlinkSync(join(directory, 'packages/cart-page'), join(directory, packagePath));
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(
            readFileSync(join(directory, SAVED_FILES_DIRECTORY, packagePath, themeFilePath), 'utf8'),
            'linked core',
        );
    });

    it('keeps a link inside a Theme directory as a link', (context) => {
        const directory = createTemporaryDirectory(context);
        const themePath = 'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme';
        const linkPath = `${themePath}/default/cart.twig`;

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            'outside.twig': 'outside',
            [`${themePath}/default/total.twig`]: 'core',
        });
        symlinkSync(join(directory, 'outside.twig'), join(directory, linkPath));
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(readlinkSync(join(directory, SAVED_FILES_DIRECTORY, linkPath)), join(directory, 'outside.twig'));
        assert.equal(
            readFileSync(join(directory, SAVED_FILES_DIRECTORY, themePath, 'default/total.twig'), 'utf8'),
            'core',
        );
    });

    const SAVE_FAILURE = /the state of the project before this composer update could not be saved/;
    const isSaveComplete = (directory: string): boolean =>
        existsSync(join(directory, SAVED_FILES_DIRECTORY, '.complete'));
    const runPreUpdateHook = (directory: string): string =>
        spawnSync('sh', ['-c', SAVE_STATE_HOOK_COMMANDS['pre-update-cmd']], { cwd: directory, encoding: 'utf8' })
            .stderr;

    it('holds the files of a Theme directory that is a symbolic link', (context) => {
        const directory = createTemporaryDirectory(context);
        const themePath = 'vendor/spryker-shop/cart-page/src/SprykerShop/Yves/CartPage/Theme';

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            'shared-theme/default/cart.twig': 'linked theme',
        });
        mkdirSync(join(directory, themePath, '..'), { recursive: true });
        symlinkSync(join(directory, 'shared-theme'), join(directory, themePath));
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(
            readFileSync(join(directory, SAVED_FILES_DIRECTORY, themePath, 'default/cart.twig'), 'utf8'),
            'linked theme',
        );
    });

    it('holds the Theme directory of a project module that is a symbolic link', (context) => {
        const directory = createTemporaryDirectory(context);

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            'modules/cart-page/Theme/default/cart.twig': 'linked project',
        });
        mkdirSync(join(directory, 'src/Pyz/Yves'), { recursive: true });
        symlinkSync(join(directory, 'modules/cart-page'), join(directory, 'src/Pyz/Yves/CartPage'));
        runComposerHook(directory, 'pre-update-cmd');

        assert.equal(
            readFileSync(join(directory, SAVED_FILES_DIRECTORY, PROJECT_THEME_FILE), 'utf8'),
            'linked project',
        );
    });

    it('lets the composer update go on and names the cause when its folder cannot be written', (context) => {
        const directory = createTemporaryDirectory(context);
        const dataDirectory = join(directory, 'data/frontend-overrides');

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            [SAVED_LOCK_PATH]: '{}',
            [`${SAVED_FILES_DIRECTORY}/.complete`]: '',
        });
        chmodSync(dataDirectory, 0o500);

        const results = (['pre-update-cmd', 'post-update-cmd'] as const).map((event) =>
            spawnSync('sh', ['-c', SAVE_STATE_HOOK_COMMANDS[event]], { cwd: directory, encoding: 'utf8' }),
        );

        chmodSync(dataDirectory, 0o700);

        assert.deepEqual(
            results.map(({ status }) => status),
            [0, 0],
        );
        assert.ok(results.every(({ stderr }) => /the hook could not write to data\/frontend-overrides/.test(stderr)));
    });

    it('is not marked complete and names the cause when vendor/composer/installed.json is missing', (context) => {
        const directory = createTemporaryDirectory(context);

        writeFiles(directory, { 'composer.lock': '{}', [CORE_THEME_FILE]: 'core' });

        const errorOutput = runPreUpdateHook(directory);

        assert.equal(isSaveComplete(directory), false);
        assert.match(errorOutput, /vendor\/composer\/installed\.json is missing/);
        assert.match(errorOutput, SAVE_FAILURE);
    });

    it('is not marked complete when a file of a Theme directory cannot be read', (context) => {
        const directory = createTemporaryDirectory(context);

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            [CORE_THEME_FILE]: 'core',
        });
        chmodSync(join(directory, CORE_THEME_FILE), 0o000);

        assert.match(runPreUpdateHook(directory), SAVE_FAILURE);
        assert.equal(isSaveComplete(directory), false);
    });

    it('is not marked complete when a directory name holds a line break', (context) => {
        const directory = createTemporaryDirectory(context);

        writeFiles(directory, {
            'composer.lock': '{}',
            [INSTALLED_PACKAGES_PATH]: '{"packages":[]}',
            'vendor/spryker-shop/cart\npage/src/SprykerShop/Yves/CartPage/Theme/default/cart.twig': 'core',
        });

        const errorOutput = runPreUpdateHook(directory);

        assert.equal(isSaveComplete(directory), false);
        assert.match(errorOutput, /holds a line break/);
    });

    it('is saved by the next update after a save that failed', (context) => {
        const directory = createTemporaryDirectory(context);

        writeFiles(directory, { 'composer.lock': '{}', [CORE_THEME_FILE]: 'core' });
        runPreUpdateHook(directory);
        writeFiles(directory, { [INSTALLED_PACKAGES_PATH]: '{"packages":[]}' });
        runPreUpdateHook(directory);

        assert.equal(isSaveComplete(directory), true);
        assert.equal(readFileSync(join(directory, SAVED_FILES_DIRECTORY, CORE_THEME_FILE), 'utf8'), 'core');
    });

    it('is kept without a warning when an update that had written composer.lock is run again', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        runComposerHook(project.root, 'pre-update-cmd');
        project.updateWithoutHook(OTHER_TEMPLATE_PATH);
        runComposerHook(project.root, 'pre-update-cmd');
        runComposerHook(project.root, 'post-update-cmd');

        const { exitCode, output } = await project.run();

        assert.equal(exitCode, 0);
        assert.doesNotMatch(output, /composer\.lock changed/);
        assert.deepEqual(await project.readStatuses(), {
            [TEMPLATE_PATH]: 'needs-port',
            [OTHER_TEMPLATE_PATH]: 'needs-port',
        });
    });

    it('is refused when the hook did not finish the copy', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        rmSync(join(project.root, SAVED_FILES_DIRECTORY, '.complete'));

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(errorOutput, /were not saved completely in \S+data\/frontend-overrides\/before/);
        assert.match(errorOutput, /the next composer update saves the state again/);
    });

    it('is compared with the core files it saved, not with the core files installed now', async (context) => {
        const project = createProject(context);

        project.updateWithHook(TEMPLATE_PATH);
        rmSync(join(project.root, SAVED_FILES_DIRECTORY, 'vendor/spryker-shop'), { recursive: true });

        assert.deepEqual(await project.readStatuses(), {});
        assert.match((await project.run()).output, /New files\s+2\s+project files or their core files did not exist/);
    });

    it('counts a project file created after the update as new, with nothing to compare', async (context) => {
        const project = createProject(context);

        project.writeProject({ [TEMPLATE_PATH]: null });
        project.updateWithHook(TEMPLATE_PATH);
        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });

        assert.deepEqual(await project.readStatuses(), {});
        assert.match((await project.run()).output, /New files\s+1\s+project file or its core file did not exist/);
    });
});
