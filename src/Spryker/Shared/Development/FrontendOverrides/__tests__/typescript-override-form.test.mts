import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { yvesApplication } from '../applications/yves/yves-application.mts';
import type { OverrideEntry } from '../scan/override-types.mts';
import { describeTypeScriptOverride } from '../typescript/typescript-override-form.mts';
import { haveSameTypeScriptSyntax } from '../typescript/typescript-source.mts';

const describeEntry = (layer: string, relativePath: string): OverrideEntry => ({
    projectPath: `src/Pyz/${layer}/CartPage/Theme/default/${relativePath}`,
    corePath: `src/SprykerShop/${layer}/CartPage/Theme/default/${relativePath}`,
    packageName: 'spryker-shop/cart-page',
    coreFrom: {
        packageName: 'spryker-shop/cart-page',
        corePath: `src/SprykerShop/${layer}/CartPage/Theme/default/${relativePath}`,
        isPackageChanged: true,
    },
    moduleName: 'CartPage',
    layer,
    kind: 'ts',
    existsAt: { from: true, to: true },
    packages: { from: null, to: null },
    isPackageChanged: true,
});

const CART_ENTRY = describeEntry('Yves', 'components/molecules/cart/cart.ts');
const describeForm = (source: string, entry: OverrideEntry = CART_ENTRY) =>
    describeTypeScriptOverride(yvesApplication, entry, source);

describe('the form of a TypeScript override', () => {
    it('is a registration for the index.ts of a component', () => {
        assert.deepEqual(
            describeForm(
                'export default register("cart", () => import("./cart"));',
                describeEntry('Yves', 'components/molecules/cart/index.ts'),
            ),
            {
                form: 'ts-registration',
            },
        );
    });

    it('is a standalone copy when the class extends nothing', () => {
        assert.deepEqual(describeForm('export default class Cart {\n    init(): void {}\n}\n'), {
            form: 'ts-standalone-copy',
        });
    });

    it('is a subclass when the class extends the core file it overrides', () => {
        assert.deepEqual(
            describeForm(
                "import CartCore from 'CartPage/components/molecules/cart/cart';\n\nexport default class Cart extends CartCore {}\n",
            ),
            { form: 'ts-subclass', importedName: 'default' },
        );
    });

    it('is a standalone copy when the class extends a base from another file', () => {
        assert.deepEqual(
            describeForm(
                "import Component from 'ShopUi/models/component';\n\nexport default class Cart extends Component {}\n",
            ),
            { form: 'ts-standalone-copy' },
        );
    });

    it('needs a port by hand when the base class is not imported by name', () => {
        const description = describeForm('export default class Cart extends window.Base {}\n');

        assert.equal(description.form, 'ts');
        assert.match(
            'problem' in description ? description.problem : '',
            /The base class "window\.Base" of Cart is not a name imported from a module.*components\/molecules\/cart\/cart\.ts/,
        );
    });

    it('needs a port by hand when the alias of a shared file resolves to the project file itself', () => {
        const description = describeForm(
            "import CartCore from '@shared/cart-page/scripts/cart';\n\nexport default class Cart extends CartCore {}\n",
            describeEntry('Shared', 'scripts/cart.ts'),
        );

        assert.equal(description.form, 'ts');
        assert.match(
            'problem' in description ? description.problem : '',
            /resolves to the project file itself and not to the core file/,
        );
    });
});

describe('a core TypeScript change', () => {
    it('is syntax only when only spaces, quotes, trailing commas and comments changed', () => {
        assert.equal(
            haveSameTypeScriptSyntax(
                "export default class Cart {\n    init(): void { this.load(1, 'next'); }\n}\n",
                '// Loads the first page.\nexport default class Cart {\n  init(): void {\n    this.load(1, "next",);\n  }\n}\n',
            ),
            true,
        );
    });

    it('is not syntax only when a value changed', () => {
        assert.equal(
            haveSameTypeScriptSyntax(
                'export default class Cart {\n    init(): void { this.load(1); }\n}\n',
                'export default class Cart {\n    init(): void { this.load(2); }\n}\n',
            ),
            false,
        );
    });

    it('is not syntax only when a side cannot be parsed', () => {
        assert.equal(haveSameTypeScriptSyntax('export const size = 1;\n', 'export const size = ;\n'), false);
    });
});
