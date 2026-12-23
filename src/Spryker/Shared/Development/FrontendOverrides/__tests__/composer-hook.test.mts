import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { SAVE_STATE_HOOK, SAVE_STATE_HOOK_COMMANDS } from '../history/saved-state.mts';
import { createTestProject } from './helpers/test-project.mts';

const TEMPLATE_PATH = 'views/cart/cart.twig';
const TEMPLATE = '<div class="cart"></div>\n';
const ADDED_LINE = 'Added a composer hook to composer.json (pre-update-cmd and post-update-cmd)';
const PRE_UPDATE_COMMAND = SAVE_STATE_HOOK_COMMANDS['pre-update-cmd'];
const POST_UPDATE_COMMAND = SAVE_STATE_HOOK_COMMANDS['post-update-cmd'];

const formatComposerJson = (content: unknown): string => `${JSON.stringify(content, null, 4)}\n`;

const createProject = (context: TestContext, composerJson: string, isStateSaved = true) => {
    const project = createTestProject(context, { [TEMPLATE_PATH]: TEMPLATE });

    project.writeFile('composer.json', composerJson);

    if (isStateSaved) {
        project.update();
    }

    return {
        ...project,
        readComposerJson: (): string => readFileSync(join(project.root, 'composer.json'), 'utf8'),
    };
};

describe('the composer hook in composer.json', () => {
    it('is added to the scripts of a composer.json that has none, and the run says so', async (context) => {
        const project = createProject(context, formatComposerJson({ name: 'acme/shop', require: { php: '>=8.3' } }));

        const { output } = await project.run();

        assert.equal(
            project.readComposerJson(),
            formatComposerJson({
                name: 'acme/shop',
                require: { php: '>=8.3' },
                scripts: { 'pre-update-cmd': PRE_UPDATE_COMMAND, 'post-update-cmd': POST_UPDATE_COMMAND },
            }),
        );
        assert.ok(output.includes(ADDED_LINE));
    });

    it('keeps the commands that the scripts hold and adds its own after them', async (context) => {
        const project = createProject(
            context,
            formatComposerJson({
                scripts: { 'pre-update-cmd': 'echo before', 'post-update-cmd': ['echo one', 'echo two'], test: 'x' },
            }),
        );

        await project.run();

        assert.deepEqual(JSON.parse(project.readComposerJson()).scripts, {
            'pre-update-cmd': ['echo before', PRE_UPDATE_COMMAND],
            'post-update-cmd': ['echo one', 'echo two', POST_UPDATE_COMMAND],
            test: 'x',
        });
    });

    it('keeps project commands that read its data folder and adds its own after them, once', async (context) => {
        const projectScripts = {
            'pre-update-cmd': ['@php tools/audit.php data/frontend-overrides/composer.lock', 'echo after'],
            'post-update-cmd': '@php tools/notify.php data/frontend-overrides/task/task.md',
        };
        const project = createProject(context, formatComposerJson({ scripts: projectScripts }));

        await project.run();
        const installed = project.readComposerJson();
        await project.run('--format=json');

        assert.deepEqual(JSON.parse(installed).scripts, {
            'pre-update-cmd': [...projectScripts['pre-update-cmd'], PRE_UPDATE_COMMAND],
            'post-update-cmd': [projectScripts['post-update-cmd'], POST_UPDATE_COMMAND],
        });
        assert.equal(project.readComposerJson(), installed);
    });

    it('replaces its commands of an earlier version and keeps the commands of the project', async (context) => {
        const earlierPreUpdateCommand =
            '[ ! -f composer.lock ] || { { [ -f data/frontend-overrides/composer.lock ] && [ ! -f data/frontend-overrides/finished ] && { [ ! -f data/frontend-overrides/composer.lock.after ] || cmp -s composer.lock data/frontend-overrides/composer.lock.after || { [ -f data/frontend-overrides/composer.lock.updating ] && cmp -s data/frontend-overrides/composer.lock.updating data/frontend-overrides/composer.lock.after; }; }; } || (mkdir -p data/frontend-overrides && cp composer.lock data/frontend-overrides/composer.lock && rm -f data/frontend-overrides/finished data/frontend-overrides/composer.lock.after data/frontend-overrides/composer.lock.updating); [ ! -f data/frontend-overrides/composer.lock ] || [ -f data/frontend-overrides/composer.lock.updating ] || cp composer.lock data/frontend-overrides/composer.lock.updating; }';
        const earlierPostUpdateCommand =
            '[ ! -f data/frontend-overrides/composer.lock ] || { cp composer.lock data/frontend-overrides/composer.lock.after && rm -f data/frontend-overrides/composer.lock.updating; }';
        const projectCommand = '[ ! -f data/frontend-overrides/task/task.md ] || echo "port the overrides"';
        const project = createProject(
            context,
            formatComposerJson({
                scripts: {
                    'pre-update-cmd': [
                        'echo before',
                        earlierPreUpdateCommand,
                        ': frontend-overrides hook; echo earlier',
                    ],
                    'post-update-cmd': [projectCommand, earlierPostUpdateCommand],
                },
            }),
        );

        const { output } = await project.run();

        assert.deepEqual(JSON.parse(project.readComposerJson()).scripts, {
            'pre-update-cmd': ['echo before', PRE_UPDATE_COMMAND],
            'post-update-cmd': [projectCommand, POST_UPDATE_COMMAND],
        });
        assert.ok(output.includes(ADDED_LINE));
    });

    it('is not added to a project whose layout the report does not support', async (context) => {
        const composerJson = formatComposerJson({ name: 'acme/shop' });
        const project = createProject(context, composerJson);

        project.writeFile('src/SprykerShop/CartPage/src/SprykerShop/Yves/CartPage/CartPageConfig.php', '<?php\n');

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(errorOutput, /keeps core modules in its own source tree/);
        assert.equal(project.readComposerJson(), composerJson);
    });

    it('changes nothing and says nothing when the hook is there', async (context) => {
        const project = createProject(context, formatComposerJson({ name: 'acme/shop' }));

        await project.run();
        const installed = project.readComposerJson();
        const { output } = await project.run();

        assert.equal(project.readComposerJson(), installed);
        assert.ok(!output.includes(ADDED_LINE));
        assert.doesNotMatch(output, /composer hook that saves the state of the project before each update is missing/);
    });

    it('leaves a composer.json in another format as it is and names the scripts to add', async (context) => {
        const composerJson = `${JSON.stringify({ name: 'acme/shop' }, null, 2)}\n`;
        const project = createProject(context, composerJson);

        const { output } = await project.run();

        assert.equal(project.readComposerJson(), composerJson);
        assert.match(
            output,
            /The composer hook that saves the state of the project before each update is missing in \S+composer\.json/,
        );
        assert.ok(output.includes('would change more than the scripts'));
        assert.ok(output.includes(SAVE_STATE_HOOK));
    });

    it('is added also by a run that fails because no state from before an update is saved', async (context) => {
        const project = createProject(context, formatComposerJson({ name: 'acme/shop' }), false);

        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.ok(errorOutput.startsWith(ADDED_LINE));
        assert.match(errorOutput, /frontend-overrides failed\. No state from before a composer update is saved in \S+/);
        assert.equal(JSON.parse(project.readComposerJson()).scripts['pre-update-cmd'], PRE_UPDATE_COMMAND);
    });

    it('is reported on the error output of a JSON run, so the output stays JSON', async (context) => {
        const project = createProject(context, formatComposerJson({ name: 'acme/shop' }));

        const { output, errorOutput } = await project.run('--format=json');

        assert.doesNotThrow(() => JSON.parse(output));
        assert.ok(errorOutput.startsWith(ADDED_LINE));
    });
});
