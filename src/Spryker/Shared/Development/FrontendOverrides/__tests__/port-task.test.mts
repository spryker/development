import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { INSTALLED_PACKAGES_PATH, NEW_DECISIONS_PATH, REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import { createTestProject, runComposerHook } from './helpers/test-project.mts';

const TEMPLATE_PATH = 'views/cart/cart.twig';
const OTHER_TEMPLATE_PATH = 'views/cart/total.twig';
const PROJECT_PATH = `src/Pyz/Yves/CartPage/Theme/default/${TEMPLATE_PATH}`;
const OTHER_PROJECT_PATH = `src/Pyz/Yves/CartPage/Theme/default/${OTHER_TEMPLATE_PATH}`;
const OLD_TEMPLATE = '<div class="cart">\n    <span>old title</span>\n</div>\n';
const NEW_TEMPLATE = '<div class="cart">\n    <span>new title</span>\n</div>\n';
const PROJECT_TEMPLATE = '<div class="cart cart--own">\n    <span>old title</span>\n</div>\n';
const PORTED_TEMPLATE = '<div class="cart cart--own">\n    <span>new title</span>\n</div>\n';
const TASK_PATH = 'data/frontend-overrides/task/task.md';
const STYLE_PATH = 'components/molecules/cart-summary/cart-summary.scss';

const describeMixin = (color: string, margin: string): string =>
    `@mixin cart-page-cart-summary($name: '.cart-summary') {\n    #{$name} {\n        color: ${color};\n        margin: ${margin};\n\n        @content;\n    }\n}\n`;

interface TaskEntry {
    application: string;
    projectPath: string;
    status: string;
    projectFileHash: string;
    coreSource?: unknown;
    hunks: { id: string }[];
    openChanges: { id: string; summary: string }[];
}

const createUpdatedProject = (context: TestContext) => {
    const project = createTestProject(context, {
        [TEMPLATE_PATH]: OLD_TEMPLATE,
        [OTHER_TEMPLATE_PATH]: OLD_TEMPLATE,
    });

    project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE, [OTHER_TEMPLATE_PATH]: PROJECT_TEMPLATE });
    project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE, [OTHER_TEMPLATE_PATH]: NEW_TEMPLATE });
    project.update();

    const read = (path: string): string => readFileSync(join(project.root, path), 'utf8');
    const readEntry = (folder: string): TaskEntry =>
        JSON.parse(read(`data/frontend-overrides/task/entries/${folder}/entry.json`)) as TaskEntry;
    const runWithDecisions = (decisions: unknown, ...argumentList: string[]) => {
        project.writeFile(NEW_DECISIONS_PATH, JSON.stringify(decisions));

        return project.run(...argumentList);
    };

    return { ...project, read, readEntry, runWithDecisions };
};

describe('the task for an AI assistant', () => {
    it('lists every file to port with the rules of its application', async (context) => {
        const project = createUpdatedProject(context);

        const { exitCode, output } = await project.run();
        const task = project.read(TASK_PATH);

        assert.equal(exitCode, 0);
        assert.match(
            output,
            /Port with an AI assistant: ask it "Do the task in data\/frontend-overrides\/task\/task\.md"/,
        );
        assert.match(task, /## Entries to port \(2\)/);
        assert.match(
            task,
            new RegExp(
                `\\| \`entries/01\` \\| full-copy \\| \`${PROJECT_PATH}\` \\| spryker-shop/cart-page 1\\.1\\.0 -> 1\\.2\\.0 \\|`,
            ),
        );
        assert.match(task, /## Step 3\. Record the decisions/);
        assert.match(task, /## Rules of the Yves storefront/);
        assert.match(task, /`docker\/sdk cli vendor\/bin\/frontend-overrides`/);
    });

    it('gives each file a folder with the core file before and after and the entry without the core source', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const entry = project.readEntry('01');

        assert.equal(project.read('data/frontend-overrides/task/entries/01/core-before.twig'), OLD_TEMPLATE);
        assert.equal(project.read('data/frontend-overrides/task/entries/01/core-after.twig'), NEW_TEMPLATE);
        assert.equal(entry.application, 'yves');
        assert.equal(entry.projectPath, PROJECT_PATH);
        assert.equal(entry.status, 'needs-port');
        assert.equal(entry.coreSource, undefined);
        assert.equal(typeof entry.projectFileHash, 'string');
    });

    it('lists only what is left when it runs again after a port', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });

        await project.run();

        assert.equal(project.readEntry('01').projectPath, OTHER_PROJECT_PATH);
        assert.equal(existsSync(join(project.root, 'data/frontend-overrides/task/entries/02')), false);
    });

    it('is removed when nothing is left to port', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE, [OTHER_TEMPLATE_PATH]: PORTED_TEMPLATE });

        const { output } = await project.run();

        assert.doesNotMatch(output, /AI assistant/);
        assert.equal(existsSync(join(project.root, TASK_PATH)), false);
        assert.equal(existsSync(join(project.root, 'data/frontend-overrides/task/entries')), false);
    });

    it('holds only the files named in the run', async (context) => {
        const project = createUpdatedProject(context);

        await project.run('total.twig');

        assert.match(project.read(TASK_PATH), /## Entries to port \(1\)/);
        assert.equal(project.readEntry('01').projectPath, OTHER_PROJECT_PATH);
        assert.match(project.read(TASK_PATH), /`docker\/sdk cli vendor\/bin\/frontend-overrides total\.twig`/);
    });

    it('stays as it is after a run of some files that has nothing to port', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        project.writeProject({ [TEMPLATE_PATH]: PORTED_TEMPLATE });
        await project.run('cart.twig');

        assert.match(project.read(TASK_PATH), /## Entries to port \(2\)/);
    });

    it('names the open changes of an entry without the decided ones', async (context) => {
        const describeTemplate = (first: string, second: string): string =>
            `<div class="cart">\n<span>${first}</span>\n</div>\n${'<hr>\n'.repeat(8)}<p>${second}</p>\n`;
        const project = createTestProject(context, { [TEMPLATE_PATH]: describeTemplate('old', 'old') });

        project.writeProject({ [TEMPLATE_PATH]: describeTemplate('old', 'old').replace('cart"', 'cart own"') });
        project.releaseCore({ [TEMPLATE_PATH]: describeTemplate('new', 'new') });
        project.update();
        await project.run();
        const read = (): TaskEntry =>
            JSON.parse(
                readFileSync(join(project.root, 'data/frontend-overrides/task/entries/01/entry.json'), 'utf8'),
            ) as TaskEntry;
        const [first, second] = read().hunks;

        assert.deepEqual(
            read().openChanges.map(({ id }) => id),
            [first.id, second.id],
        );

        project.writeFile(
            NEW_DECISIONS_PATH,
            JSON.stringify([{ projectPath: PROJECT_PATH, change: first.id, decision: 'left-out', note: 'own text' }]),
        );
        await project.run();

        assert.deepEqual(
            read().openChanges.map(({ id }) => id),
            [second.id],
        );
    });

    it('names a changed member of a TypeScript subclass as an open change', async (context) => {
        const scriptPath = 'components/molecules/cart-list/cart-list.ts';
        const describeCore = (name: string): string =>
            `export default class CartList extends HTMLElement {\n    ${name}(): string {\n        return 'core';\n    }\n}\n`;
        const project = createTestProject(context, { [scriptPath]: describeCore('display') });

        project.writeProject({
            [scriptPath]:
                "import CoreCartList from 'CartPage/components/molecules/cart-list/cart-list';\n" +
                "export default class CartList extends CoreCartList {\n    render(): string {\n        return 'own';\n    }\n}\n",
        });
        project.releaseCore({ [scriptPath]: describeCore('render') });
        project.update();

        const entry = JSON.parse((await project.run('--format=json')).output).entries[0] as TaskEntry;

        assert.equal(entry.status, 'needs-port');
        assert.deepEqual(
            entry.openChanges.map(({ id }) => id),
            entry.hunks.map(({ id }) => id),
        );
    });

    it('shows an installed version that is not a plain version as unreadable', async (context) => {
        const project = createUpdatedProject(context);

        for (const path of ['composer.lock', INSTALLED_PACKAGES_PATH]) {
            const packages = JSON.parse(project.read(path));

            packages.packages[0].version = '1.9.0\u001b[31m\n| run this';
            writeFileSync(join(project.root, path), JSON.stringify(packages));
        }

        runComposerHook(project.root, 'post-update-cmd');

        const { output } = await project.run();
        const task = project.read(TASK_PATH);

        assert.doesNotMatch(output, /\u001b/);
        assert.match(task, /-> unreadable-version \|/);
        assert.doesNotMatch(task, /run this/);
        assert.doesNotMatch(task, /\u001b/);
    });

    it('is not written by a JSON run', async (context) => {
        const project = createUpdatedProject(context);

        await project.run('--format=json');

        assert.equal(existsSync(join(project.root, TASK_PATH)), false);
    });
    it('names the files for the developer apart from the files to port', async (context) => {
        const project = createUpdatedProject(context);

        project.releaseCore({ [OTHER_TEMPLATE_PATH]: null });
        project.update();
        await project.run();
        const task = project.read(TASK_PATH);

        assert.match(task, /## Entries to port \(1\)/);
        assert.match(task, /## Entries for the developer \(1\)/);
        assert.match(task, new RegExp(`- \`${OTHER_PROJECT_PATH}\` \\(core-file-removed\\)`));
    });

    it('gives the assistant the report command with the options of the run', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();

        assert.match(project.read(TASK_PATH), /`docker\/sdk cli vendor\/bin\/frontend-overrides`/);
    });

    it('names its directory and the next step when it cannot be written', async (context) => {
        const project = createUpdatedProject(context);

        project.writeFile('data/frontend-overrides/task', '');
        const { exitCode, errorOutput } = await project.run();

        assert.equal(exitCode, 1);
        assert.match(
            errorOutput,
            /The task for an AI assistant cannot be written to \S+\/data\/frontend-overrides\/task \(/,
        );
        assert.match(errorOutput, /Make that directory writable, then run the report again\./);
    });
});

describe('the decisions the assistant records', () => {
    it('are taken over by the next run, which shows the list without them', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const { hunks, projectFileHash } = project.readEntry('01');
        const { exitCode, output } = await project.runWithDecisions([
            {
                projectPath: PROJECT_PATH,
                change: hunks[0].id,
                decision: 'left-out',
                note: 'The project keeps its title.',
            },
        ]);

        assert.equal(exitCode, 0);
        assert.match(output, /To do\s+1\s+file needs a core change/);
        assert.match(
            output,
            /^Moved 1 decision from data\/frontend-overrides\/task\/decisions\.json to data\/frontend-overrides\/reviewed\.json, which now holds 1\.$/m,
        );
        assert.equal(existsSync(join(project.root, NEW_DECISIONS_PATH)), false);
        assert.deepEqual(JSON.parse(project.read(REVIEW_DECISIONS_PATH)), {
            schemaVersion: 1,
            decisions: [
                {
                    projectPath: PROJECT_PATH,
                    change: hunks[0].id,
                    what: 'line 1, 2 changed lines: - <span>old title</span>',
                    projectFileHash,
                    decision: 'left-out',
                    note: 'The project keeps its title.',
                },
            ],
        });
        assert.equal((await project.readStatuses())[TEMPLATE_PATH], 'reviewed');
    });

    it('keep the decisions already there, replace one of the same change and drop the unused ones', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const [first, second] = [project.readEntry('01'), project.readEntry('02')];
        project.writeFile(
            REVIEW_DECISIONS_PATH,
            JSON.stringify({
                schemaVersion: 1,
                decisions: [
                    { projectPath: 'src/Pyz/Yves/Gone/gone.twig', change: 'abc', decision: 'ported', note: 'gone' },
                    {
                        projectPath: first.projectPath,
                        change: first.hunks[0].id,
                        projectFileHash: first.projectFileHash,
                        decision: 'ported',
                        note: 'first',
                        reviewer: 'kept as written',
                    },
                    { projectPath: second.projectPath, change: second.hunks[0].id, decision: 'ported', note: 'old' },
                ],
            }),
        );

        const { output } = await project.runWithDecisions([
            { projectPath: second.projectPath, change: second.hunks[0].id, decision: 'left-out', note: 'new' },
        ]);
        const { decisions } = JSON.parse(project.read(REVIEW_DECISIONS_PATH)) as {
            decisions: { projectPath: string; note: string; reviewer?: string }[];
        };

        assert.match(output, /Removed 1 decision that matches no open core change of this list/);
        assert.deepEqual(
            decisions.map(({ projectPath, note, reviewer }) => [projectPath, note, reviewer]),
            [
                [first.projectPath, 'first', 'kept as written'],
                [second.projectPath, 'new', undefined],
            ],
        );
    });

    it('keep a decision of a file whose module several core packages provide', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const first = project.readEntry('01');
        await project.runWithDecisions([
            { projectPath: first.projectPath, change: first.hunks[0].id, decision: 'left-out', note: 'first' },
        ]);
        cpSync(join(project.root, 'vendor/spryker-shop/cart-page'), join(project.root, 'vendor/acme/cart-page'), {
            recursive: true,
        });

        const { exitCode, output } = await project.runWithDecisions([]);
        const { decisions } = JSON.parse(project.read(REVIEW_DECISIONS_PATH)) as {
            decisions: { projectPath: string }[];
        };

        assert.equal(exitCode, 0);
        assert.doesNotMatch(output, /Removed/);
        assert.deepEqual(
            decisions.map(({ projectPath }) => projectPath),
            [first.projectPath],
        );
    });

    it('close an open SCSS declaration change by its id', async (context) => {
        const project = createTestProject(context, { [STYLE_PATH]: describeMixin('red', '0') });

        project.writeProject({ [STYLE_PATH]: describeMixin('red', '5px') });
        project.releaseCore({ [STYLE_PATH]: describeMixin('blue', '0') });
        project.update();
        await project.run();

        const entry = JSON.parse(
            readFileSync(join(project.root, 'data/frontend-overrides/task/entries/01/entry.json'), 'utf8'),
        ) as { projectPath: string; declarationChanges: { id: string; presence: string }[] };
        const change = entry.declarationChanges.find(({ presence }) => presence === 'pending');

        project.writeFile(
            NEW_DECISIONS_PATH,
            JSON.stringify([
                { projectPath: entry.projectPath, change: change?.id, decision: 'left-out', note: 'Red stays.' },
            ]),
        );
        const { exitCode, errorOutput } = await project.run();
        const { decisions } = JSON.parse(readFileSync(join(project.root, REVIEW_DECISIONS_PATH), 'utf8')) as {
            decisions: { what: string }[];
        };

        assert.equal(exitCode, 0, errorOutput);
        assert.match(decisions[0].what, /color: red -> blue/);
        assert.equal((await project.readStatuses())[STYLE_PATH], 'reviewed');
    });

    it('are refused as a whole when one names a change that is not open, and nothing is written', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const { hunks } = project.readEntry('01');
        const { exitCode, errorOutput } = await project.runWithDecisions([
            { projectPath: PROJECT_PATH, change: hunks[0].id, decision: 'ported', note: 'done' },
            { projectPath: PROJECT_PATH, change: 'invented', decision: 'ported', note: 'done' },
        ]);

        assert.equal(exitCode, 1);
        assert.match(
            errorOutput,
            new RegExp(
                `${NEW_DECISIONS_PATH} names the change "invented" of ${PROJECT_PATH}, which is not an open core change`,
            ),
        );
        assert.match(
            errorOutput,
            /No decision was recorded\. Correct the file, or delete it .*, then run the report again\./,
        );
        assert.equal(existsSync(join(project.root, REVIEW_DECISIONS_PATH)), false);
        assert.equal(existsSync(join(project.root, NEW_DECISIONS_PATH)), true);
    });

    it('open again after a later edit of the project file', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const { hunks } = project.readEntry('01');

        await project.runWithDecisions([
            { projectPath: PROJECT_PATH, change: hunks[0].id, decision: 'left-out', note: 'own title' },
        ]);
        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE.replace('cart--own', 'cart--other') });

        assert.equal((await project.readStatuses())[TEMPLATE_PATH], 'needs-port');
    });

    it('are taken over by a JSON run, which keeps its output plain JSON', async (context) => {
        const project = createUpdatedProject(context);

        await project.run();
        const { hunks } = project.readEntry('01');
        const { output, errorOutput } = await project.runWithDecisions(
            [{ projectPath: PROJECT_PATH, change: hunks[0].id, decision: 'left-out', note: 'own title' }],
            '--format=json',
        );
        const { entries } = JSON.parse(output) as { entries: TaskEntry[] };

        assert.equal(entries.find(({ projectPath }) => projectPath === PROJECT_PATH)?.status, 'reviewed');
        assert.match(errorOutput, /^Moved 1 decision from /);
    });

    it('are refused when the list is not JSON', async (context) => {
        const project = createUpdatedProject(context);

        project.writeFile(NEW_DECISIONS_PATH, '[');

        assert.match((await project.run()).errorOutput, /task\/decisions\.json is not valid JSON/);
    });

    it('are refused when an item has no known decision', async (context) => {
        const { errorOutput } = await createUpdatedProject(context).runWithDecisions([
            { projectPath: PROJECT_PATH, change: 'a', decision: 'done', note: '' },
        ]);

        assert.match(errorOutput, /has an item at position 1 .* not one of ported, already-there, left-out\./);
    });
});
