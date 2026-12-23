import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { findChangedPackages, readInstalledPackages } from '../history/lock.mts';
import { createTemporaryDirectory } from './helpers/test-project.mts';

const readLockWithDistribution = (context: TestContext, reference: string) => {
    const path = join(createTemporaryDirectory(context), 'installed.json');

    writeFileSync(
        path,
        JSON.stringify({
            packages: [{ name: 'spryker-shop/cart-page', version: 'dev-main', dist: { type: 'zip', reference } }],
        }),
    );

    return readInstalledPackages(path, 'Run composer install.');
};

describe('a package that composer gives only as a distribution', () => {
    it('counts as changed when the reference of its distribution changed under the same version', async (context) => {
        const changes = findChangedPackages(
            await readLockWithDistribution(context, 'a'.repeat(40)),
            await readLockWithDistribution(context, 'b'.repeat(40)),
        );

        assert.deepEqual(
            changes.map(({ name }) => name),
            ['spryker-shop/cart-page'],
        );
    });

    it('counts as unchanged when the reference of its distribution is the same', async (context) => {
        const changes = findChangedPackages(
            await readLockWithDistribution(context, 'a'.repeat(40)),
            await readLockWithDistribution(context, 'a'.repeat(40)),
        );

        assert.deepEqual(changes, []);
    });
});
