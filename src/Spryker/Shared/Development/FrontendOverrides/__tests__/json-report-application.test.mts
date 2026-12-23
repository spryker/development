import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createTestProject } from './helpers/test-project.mts';

const TEMPLATE_PATH = 'views/cart/cart.twig';
const OLD_TEMPLATE = '<div class="cart">\n    <span>old title</span>\n</div>\n';
const NEW_TEMPLATE = '<div class="cart">\n    <span>new title</span>\n</div>\n';
const PROJECT_TEMPLATE = '<div class="cart cart--own">\n    <span>old title</span>\n</div>\n';

describe('the JSON report', () => {
    it('names the application of every entry, so a reader can pick the rules of that application', async (context) => {
        const project = createTestProject(context, { [TEMPLATE_PATH]: OLD_TEMPLATE });

        project.writeProject({ [TEMPLATE_PATH]: PROJECT_TEMPLATE });
        project.releaseCore({ [TEMPLATE_PATH]: NEW_TEMPLATE });
        project.update();

        const { entries } = JSON.parse((await project.run('--format=json')).output) as {
            entries: { application: string }[];
        };

        assert.deepEqual(
            entries.map(({ application }) => application),
            ['yves'],
        );
    });
});
