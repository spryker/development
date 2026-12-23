import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { judgeHunks } from '../analysis/core-change-presence.mts';
import { diffCoreContents } from '../analysis/core-differ.mts';

const judge = async (oldCore: string, newCore: string, project: string) =>
    judgeHunks(
        (await diffCoreContents('core.twig', oldCore, newCore)).map((hunk) => ({
            hunk,
            coreBlockNames: [],
            replacingBlockNames: [],
            reachesProject: false,
        })),
        project,
        newCore,
    );

const OLD_CORE = '<ul>\n    <li class="first">one</li>\n    <li class="last">two</li>\n</ul>\n';
const NEW_CORE =
    '<ul>\n    <li class="first">one</li>\n    <li class="extra">new</li>\n    <li class="last">two</li>\n</ul>\n';

describe('a core line', () => {
    it('is pending while the project file does not have it', async () => {
        assert.deepEqual(await judge(OLD_CORE, NEW_CORE, OLD_CORE), ['pending']);
    });

    it('is held when the project file has it at the same place', async () => {
        assert.deepEqual(await judge(OLD_CORE, NEW_CORE, NEW_CORE.replaceAll('    ', '  ')), ['held']);
    });

    it('is not applicable when the project file has neither the old nor the new code', async () => {
        assert.deepEqual(
            await judge('<a href="{{ oldUrl }}">\n', '<a href="{{ newUrl }}">\n', '<button type="button">\n'),
            ['not-applicable'],
        );
    });

    it('is not kept open by words that the project only names in its extends tag', async () => {
        const oldCore = '{{ render(page, layout) }}\n';
        const newCore = '{{ show(item) }}\n';

        assert.deepEqual(await judge(oldCore, newCore, "{% extends render('layout', '@Core:page') %}\n"), [
            'not-applicable',
        ]);
        assert.deepEqual(await judge(oldCore, newCore, "{{ render('layout', '@Core:page') }}\n"), ['pending']);
    });

    it('is pending when the extends tag itself changed and the project keeps the old one', async () => {
        assert.deepEqual(
            await judge(
                "{% extends template('page-old') %}\n",
                "{% extends template('page-new') %}\n",
                "{% extends template('page-old') %}\n<hr>\n",
            ),
            ['pending'],
        );
    });

    it('is pending when the project keeps one of two changed parts around an inner block tag', async () => {
        assert.deepEqual(
            await judge(
                '<button {% block attrs %}type="submit"{% endblock %}>Buy</button>\n',
                '<button {% block attrs %}type="button"{% endblock %}>Add to cart</button>\n',
                "<button {{ block('attrs') }}>Buy</button>\n",
            ),
            ['pending'],
        );
    });

    it('is pending when the core changed the spaces inside a line and the project keeps the old ones', async () => {
        assert.deepEqual(
            await judge(
                'export const isCode = (value: string) => /^AB  CD$/.test(value);\n',
                'export const isCode = (value: string) => /^AB CD$/.test(value);\n',
                'export const isCode = (value: string) => /^AB  CD$/.test(value);\n',
            ),
            ['pending'],
        );
    });
});

describe('the core diff', () => {
    it('keeps a change of the spaces inside a line', async () => {
        const hunks = await diffCoreContents('core.twig', '<pre>A  B</pre>\n', '<pre>A B</pre>\n');

        assert.equal(hunks.length, 1);
    });

    it('ignores a change of the indentation alone', async () => {
        assert.deepEqual(
            await diffCoreContents('core.twig', '<div>\n<b>A</b>\n</div>\n', '<div>\n    <b>A</b>\n</div>\n'),
            [],
        );
    });
});
