import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { NEW_DECISIONS_PATH, REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import { createTestProject, runComposerScripts } from './helpers/test-project.mts';

const COMMAND_PATH = fileURLToPath(new URL('../../../../../../bin/frontend-overrides', import.meta.url));
const THEME_PATH = 'src/Pyz/Yves/CartPage/Theme/default';
const TITLE_PATH = 'views/cart/title.twig';
const TOTAL_PATH = 'views/cart/total.twig';
const TASK_PATH = 'data/frontend-overrides/task/task.md';
const ASSISTANT_LINE = 'Port with an AI assistant: ask it "Do the task in data/frontend-overrides/task/task.md"';
const CORE_TEMPLATE_1 = '<div class="cart">\n    <span>old title</span>\n</div>\n';
const CORE_TEMPLATE_2 = '<div class="cart">\n    <span>new title</span>\n</div>\n';
const CORE_TEMPLATE_3 = '<div class="cart">\n    <span>new title</span>\n    <em>badge</em>\n</div>\n';
const PROJECT_TEMPLATE = '<div class="cart cart--own">\n    <span>old title</span>\n</div>\n';
const PORTED_TEMPLATE = '<div class="cart cart--own">\n    <span>new title</span>\n</div>\n';

describe('a developer who updates core packages with composer', () => {
    it('sees the list, lets an assistant port it, and starts a new list with the next update', (context) => {
        const project = createTestProject(context, { [TITLE_PATH]: CORE_TEMPLATE_1, [TOTAL_PATH]: CORE_TEMPLATE_1 });
        const runCommand = (...argumentList: string[]) =>
            spawnSync(COMMAND_PATH, argumentList, {
                cwd: project.root,
                encoding: 'utf8',
                env: {
                    ...process.env,
                    NO_COLOR: '1',
                    PATH: `${dirname(project.phpPath)}${delimiter}${process.env.PATH}`,
                },
            });
        const composerUpdate = (files: Record<string, string>): void => {
            runComposerScripts(project.root, 'pre-update-cmd');
            project.releaseCore(files);
            project.updateWithoutHook();
            runComposerScripts(project.root, 'post-update-cmd');
        };
        const read = (path: string): string => readFileSync(join(project.root, path), 'utf8');
        const readEntry = (folder: string) =>
            JSON.parse(read(`data/frontend-overrides/task/entries/${folder}/entry.json`)) as {
                projectPath: string;
                hunks: { id: string; presence: string }[];
            };

        project.writeProject({ [TITLE_PATH]: PROJECT_TEMPLATE, [TOTAL_PATH]: PROJECT_TEMPLATE });
        project.writeFile('composer.json', `${JSON.stringify({ name: 'acme/shop' }, null, 4)}\n`);

        const beforeHook = runCommand();

        assert.equal(beforeHook.status, 1);
        assert.match(beforeHook.stderr, /^Added a composer hook to composer\.json/);
        assert.match(beforeHook.stderr, /No state from before a composer update is saved in \S+ yet/);

        composerUpdate({ [TITLE_PATH]: CORE_TEMPLATE_2, [TOTAL_PATH]: CORE_TEMPLATE_2 });
        const first = runCommand();

        assert.equal(first.status, 0, first.stderr);
        assert.match(first.stdout, /^Overrides report {2}data\/frontend-overrides\/before -> now/);
        assert.match(first.stdout, /To do\s+2\s+files need a core change/);
        assert.match(first.stdout, /title\.twig/);
        assert.ok(first.stdout.includes(ASSISTANT_LINE));
        assert.match(read(TASK_PATH), /## Entries to port \(2\)/);

        project.writeProject({ [TITLE_PATH]: PORTED_TEMPLATE });
        const afterPort = runCommand();
        const totalEntry = readEntry('01');

        assert.match(afterPort.stdout, /To do\s+1\s+file needs a core change/);
        assert.equal(totalEntry.projectPath, `${THEME_PATH}/${TOTAL_PATH}`);

        project.writeFile(
            NEW_DECISIONS_PATH,
            JSON.stringify([
                {
                    projectPath: totalEntry.projectPath,
                    change: totalEntry.hunks.find(({ presence }) => presence === 'pending')?.id,
                    decision: 'left-out',
                    note: 'The total keeps its old title on purpose.',
                },
            ]),
        );
        const finished = runCommand();

        assert.equal(finished.status, 0, finished.stderr);
        assert.match(finished.stdout, /^Moved 1 decision from \S+\/task\/decisions\.json to \S+\/reviewed\.json/m);
        assert.match(finished.stdout, /To do\s+0/);
        assert.match(finished.stdout, /Decided\s+1/);
        assert.match(finished.stdout, /Nothing is left to port: the next composer update starts a new list\./);
        assert.ok(!finished.stdout.includes(ASSISTANT_LINE));
        assert.equal(existsSync(join(project.root, TASK_PATH)), false);
        assert.equal(existsSync(join(project.root, REVIEW_DECISIONS_PATH)), true);

        project.writeFile(NEW_DECISIONS_PATH, '[]');
        composerUpdate({ [TITLE_PATH]: CORE_TEMPLATE_3, [TOTAL_PATH]: CORE_TEMPLATE_2 });
        assert.equal(existsSync(join(project.root, REVIEW_DECISIONS_PATH)), false);
        assert.equal(existsSync(join(project.root, NEW_DECISIONS_PATH)), false);
        const next = runCommand();

        assert.match(next.stdout, /1 package changed in vendor\/composer\/installed\.json/);
        assert.match(next.stdout, /To do\s+1\s+file needs a core change/);
        assert.equal(readEntry('01').projectPath, `${THEME_PATH}/${TITLE_PATH}`);
        assert.match(read('data/frontend-overrides/task/entries/01/core-before.twig'), /new title<\/span>\n<\/div>/);
        assert.match(read('data/frontend-overrides/task/entries/01/core-after.twig'), /<em>badge<\/em>/);
    });
});
