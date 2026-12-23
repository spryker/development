import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { diffCoreContents } from '../analysis/core-differ.mts';
import { createTemporaryDirectory } from './helpers/test-project.mts';

const describeList = (first: string, second: string): string =>
    [
        '<ul>',
        ...Array.from({ length: 9 }, (_, index) => `    <li>a ${index}</li>`),
        `    <span>${first}</span>`,
        ...Array.from({ length: 9 }, (_, index) => `    <li>b ${index}</li>`),
        `    <span>${second}</span>`,
        '</ul>',
        '',
    ].join('\n');
const OLD_BLOCKS =
    '{% block content %}\n    <div class="box">\n        {{ content }}\n    </div>\n{% endblock %}\n\n' +
    '{% block footer %}\n    <div class="box">\n        {{ footer }}\n    </div>\n{% endblock %}\n';
const NEW_BLOCKS =
    '{% block footer %}\n    <div class="box">\n        {{ footer }}\n        {{ extra }}\n    </div>\n{% endblock %}\n\n' +
    '{% block content %}\n    <div class="box">\n        {{ content }}\n    </div>\n{% endblock %}\n';

const readHunks = async () =>
    [
        ...(await diffCoreContents('cart.twig', describeList('one', 'two'), describeList('ONE', 'TWO'))),
        ...(await diffCoreContents('cart.twig', OLD_BLOCKS, NEW_BLOCKS)),
    ].map(({ id, lines }) => ({ id, lines }));

const useGlobalGitConfiguration = (context: TestContext, configuration: string): void => {
    const configurationPath = join(createTemporaryDirectory(context), 'gitconfig');
    const previousPath = process.env.GIT_CONFIG_GLOBAL;

    writeFileSync(configurationPath, configuration);
    process.env.GIT_CONFIG_GLOBAL = configurationPath;
    context.after(() => {
        if (previousPath === undefined) {
            delete process.env.GIT_CONFIG_GLOBAL;
        } else {
            process.env.GIT_CONFIG_GLOBAL = previousPath;
        }
    });
};

describe('the core diff', () => {
    it('gives the same hunks whatever diff settings the git configuration of the machine holds', async (context) => {
        useGlobalGitConfiguration(context, '');
        const defaultHunks = await readHunks();

        useGlobalGitConfiguration(
            context,
            '[diff]\n\talgorithm = histogram\n\tinterHunkContext = 10\n\tindentHeuristic = false\n\tsuppressBlankEmpty = true\n',
        );

        assert.deepEqual(await readHunks(), defaultHunks);
    });

    it('reads a changed line that holds a line separator and a hunk header as one line of one hunk', async () => {
        const forgedLine = '<span>a\u2028@@ -1,1 +1,1 @@</span>';

        const hunks = await diffCoreContents('cart.twig', '<span>a</span>\n', `${forgedLine}\n`);

        assert.deepEqual(
            hunks.map(({ lines }) => lines),
            [['-<span>a</span>', `+${forgedLine}`]],
        );
    });
});
