import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffCoreContents } from '../analysis/core-differ.mts';
import { analyzeScssOverride } from '../scss/scss-override-analyzer.mts';

const describeMixin = (body: string): string =>
    `@mixin cart-page-cart($name: '.cart') {\n    #{$name} {\n${body}\n\n        @content;\n    }\n}\n`;

const analyze = async (oldCoreSource: string, newCoreSource: string, projectSource: string) =>
    analyzeScssOverride({
        projectPath: 'project.scss',
        corePath: 'core.scss',
        projectSource,
        oldCoreSource,
        newCoreSource,
        hunks: await diffCoreContents('core.scss', oldCoreSource, newCoreSource),
    });

describe('a core style change', () => {
    const oldCore = describeMixin('        color: red;\n        margin: 0;');
    const newCore = describeMixin('        color: blue;\n        margin: 0;');

    it('is listed with its old and new value when the project keeps its own copy of the mixin', async () => {
        const analysis = await analyze(oldCore, newCore, describeMixin('        color: red;\n        margin: 5px;'));

        assert.equal(analysis.status, 'needs-port');
        assert.deepEqual(
            analysis.details?.declarationChanges.map(({ property, oldValue, newValue, presence }) => ({
                property,
                oldValue,
                newValue,
                presence,
            })),
            [{ property: 'color', oldValue: 'red', newValue: 'blue', presence: 'pending' }],
        );
    });

    it('is left to the developer when the project file cannot be parsed', async () => {
        const analysis = await analyze(oldCore, newCore, `${describeMixin('        color: red;')}\n.broken {\n`);

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /The SCSS file project\.scss cannot be parsed/);
    });

    it('arrives when the project includes the core mixin', async () => {
        const project = '@include cart-page-cart {\n    padding: 0;\n}\n';

        assert.equal((await analyze(oldCore, newCore, project)).status, 'arrives');
    });

    it('is syntax only when the values mean the same', async () => {
        const analysis = await analyze(
            describeMixin('        color: #ffffff;'),
            describeMixin('        color: #fff;'),
            describeMixin('        color: red;'),
        );

        assert.equal(analysis.status, 'syntax-only');
    });

    it('names the file whose syntax is broken', async () => {
        const analysis = await analyze(oldCore, newCore, '.cart { color: red;');

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /project\.scss/);
    });
});

describe('a core call of a renamed mixin', () => {
    const oldCore = '.cart {\n    @include spacing(8px);\n}\n';
    const newCore = '.cart {\n    @include gap(8px);\n}\n';
    const readPresences = async (projectSource: string) =>
        (await analyze(oldCore, newCore, projectSource)).details?.declarationChanges.map(({ presence }) => presence);

    it('is open when the project calls the old mixin under another selector with its own arguments', async () => {
        assert.deepEqual(await readPresences('.basket {\n    @include spacing(12px);\n}\n'), ['pending']);
    });

    it('is not open when the project calls only the new mixin', async () => {
        assert.deepEqual(await readPresences('.basket {\n    @include gap(12px);\n}\n'), ['not-applicable']);
    });
});

describe('a core rule added to a mixin the project includes', () => {
    const oldCore = describeMixin('        display: flex;');
    const newCore = describeMixin(
        '        display: flex;\n\n        &:focus-visible {\n            outline: 2px solid blue;\n        }',
    );

    it('is hidden by an important project rule of a less specific selector', async () => {
        const analysis = await analyze(
            oldCore,
            newCore,
            '@include cart-page-cart {\n    outline: none !important;\n}\n',
        );

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /Your rule "" \(line 2\) sets "outline" and wins over the new core rule/);
    });

    it('arrives past an ordinary project rule of a less specific selector', async () => {
        const analysis = await analyze(oldCore, newCore, '@include cart-page-cart {\n    outline: none;\n}\n');

        assert.equal(analysis.status, 'arrives');
    });

    it('arrives past a project rule that sets the property only for a narrower selector', async () => {
        const analysis = await analyze(
            oldCore,
            newCore,
            '@include cart-page-cart {\n    &.cart--own:focus-visible {\n        outline: none !important;\n    }\n}\n',
        );

        assert.equal(analysis.status, 'arrives');
    });

    it('is hidden by an important project shorthand that covers the property the core added', async () => {
        const analysis = await analyze(
            oldCore,
            describeMixin('        display: flex;\n\n        &:hover {\n            border-color: blue;\n        }'),
            '@include cart-page-cart {\n    border: 0 !important;\n}\n',
        );

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /sets "border" and wins over the new core rule/);
    });

    it('arrives past an important project shorthand that does not cover the property the core added', async () => {
        const analysis = await analyze(
            oldCore,
            describeMixin('        display: flex;\n\n        &:hover {\n            border-radius: 4px;\n        }'),
            '@include cart-page-cart {\n    border: 0 !important;\n}\n',
        );

        assert.equal(analysis.status, 'arrives');
    });

    it('is not reported when a stronger project rule for the same state takes over from the hiding rule', async () => {
        const analysis = await analyze(
            oldCore,
            newCore,
            '@include cart-page-cart {\n    outline: none !important;\n\n    &:focus-visible {\n        outline: 2px solid blue !important;\n    }\n}\n',
        );

        assert.equal(analysis.status, 'arrives');
    });
});

describe('a core change of syntax alone', () => {
    const project = describeMixin('        color: red;');
    const readSyntaxChange = async (oldCoreSource: string, newCoreSource: string) => {
        const analysis = await analyze(oldCoreSource, newCoreSource, project);

        return { status: analysis.status, syntaxKinds: analysis.details?.syntaxKinds };
    };

    it('names the switch to a built-in module', async () => {
        assert.deepEqual(
            await readSyntaxChange(
                describeMixin('        color: red;'),
                `@use 'sass:map';\n\n${describeMixin('        color: red;')}`,
            ),
            { status: 'syntax-only', syntaxKinds: ['builtin-module-use'] },
        );
    });

    it('names a module the core started to use', async () => {
        assert.deepEqual(
            await readSyntaxChange(
                describeMixin('        color: red;'),
                `@use '../../shared' as *;\n\n${describeMixin('        color: red;')}`,
            ),
            { status: 'syntax-only', syntaxKinds: ['module-use'] },
        );
    });

    it('names the switch from map-get to map.get', async () => {
        assert.deepEqual(
            await readSyntaxChange(
                describeMixin('        color: map-get($colors, red);'),
                describeMixin('        color: map.get($colors, red);'),
            ),
            { status: 'syntax-only', syntaxKinds: ['map-get-function'] },
        );
    });

    it('names a value written another way', async () => {
        assert.deepEqual(
            await readSyntaxChange(describeMixin('        color: #ffffff;'), describeMixin('        color: #fff;')),
            { status: 'syntax-only', syntaxKinds: ['value-notation'] },
        );
    });

    it('names a trailing comma dropped from a list of several values', async () => {
        assert.deepEqual(
            await readSyntaxChange(
                describeMixin('        margin: nth((1px, 2px,), 1);'),
                describeMixin('        margin: nth((1px, 2px), 1);'),
            ),
            { status: 'syntax-only', syntaxKinds: ['value-notation'] },
        );
    });

    it('still needs a port when a list of one value loses its trailing comma and becomes a number', async () => {
        const analysis = await analyze(
            describeMixin('        margin: nth((970px,), 1);'),
            describeMixin('        margin: nth((970px), 1);'),
            project,
        );

        assert.equal(analysis.status, 'needs-port');
    });

    it('names a changed comment', async () => {
        assert.deepEqual(
            await readSyntaxChange(
                describeMixin('        // old note\n        color: red;'),
                describeMixin('        // new note\n        color: red;'),
            ),
            { status: 'syntax-only', syntaxKinds: ['comments'] },
        );
    });

    it('names whitespace when nothing else changed', async () => {
        assert.deepEqual(
            await readSyntaxChange(describeMixin('        color: red;'), describeMixin('        color:   red;')),
            { status: 'syntax-only', syntaxKinds: ['whitespace'] },
        );
    });

    it('still needs a port when a real change comes with it', async () => {
        const analysis = await analyze(
            describeMixin('        color: map-get($colors, red);\n        margin: 0;'),
            describeMixin('        color: map.get($colors, red);\n        margin: 4px;'),
            describeMixin('        color: blue;\n        margin: 0;'),
        );

        assert.equal(analysis.status, 'needs-port');
        assert.deepEqual(
            analysis.details?.declarationChanges.map(({ property }) => property),
            ['margin'],
        );
    });

    it('still needs a port when the core replaces an import with a forward', async () => {
        const analysis = await analyze(
            `@import '../../shared';\n\n${describeMixin('        color: red;')}`,
            `@forward '../../shared';\n\n${describeMixin('        color: red;')}`,
            project,
        );

        assert.equal(analysis.status, 'needs-port');
    });
});

describe('a base hook the core added to a mixin', () => {
    const describeGuardedMixin = (hookName: string, body: string): string =>
        describeMixin(
            `        @if meta.mixin-exists(${hookName}) {\n            @include ${hookName};\n        }\n\n${body}`,
        );
    const oldCore = describeMixin('        color: red;');

    it('is its own status when the project keeps its own copy of the mixin', async () => {
        const analysis = await analyze(
            oldCore,
            describeGuardedMixin('cart-page-cart-base-hook', '        color: red;'),
            describeMixin('        color: blue;'),
        );

        assert.equal(analysis.status, 'core-base-hook-added');
        assert.deepEqual(analysis.details?.baseHooks, ['cart-page-cart-base-hook']);
    });

    it('arrives when the project includes the core mixin', async () => {
        const analysis = await analyze(
            oldCore,
            describeGuardedMixin('cart-page-cart-base-hook', '        color: red;'),
            '@include cart-page-cart {\n    padding: 0;\n}\n',
        );

        assert.equal(analysis.status, 'arrives');
    });

    it('needs a port when the core changed a value next to the hook', async () => {
        const analysis = await analyze(
            oldCore,
            describeGuardedMixin('cart-page-cart-base-hook', '        color: green;'),
            describeMixin('        color: blue;'),
        );

        assert.equal(analysis.status, 'needs-port');
        assert.deepEqual(analysis.details?.baseHooks, ['cart-page-cart-base-hook']);
    });

    it('is not taken for a hook when the guard names another mixin', async () => {
        const analysis = await analyze(
            oldCore,
            describeGuardedMixin('cart-page-summary-base-hook', '        color: red;'),
            describeMixin('        color: blue;'),
        );

        assert.equal(analysis.status, 'needs-port');
        assert.deepEqual(analysis.details?.baseHooks, []);
    });
});
