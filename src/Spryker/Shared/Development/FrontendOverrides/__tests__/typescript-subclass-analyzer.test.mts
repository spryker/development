import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffCoreContents } from '../analysis/core-differ.mts';
import { analyzeTypeScriptSubclass } from '../typescript/typescript-subclass-analyzer.mts';

const describeCore = (members: string): string => `export default class Cart extends Component {\n${members}\n}\n`;
const describeProject = (members: string): string =>
    `import CoreCart from 'CartPage/cart';\nexport default class Cart extends CoreCart {\n${members}\n}\n`;

const OLD_MEMBERS = 'init(): void { this.load(1); }\nload(page: number): void { request(page); }';
const NEW_MEMBERS = 'init(): void { this.load(2); }\nload(page: number): void { request(page); }';

const analyze = async (
    project: string,
    { oldMembers = OLD_MEMBERS, newMembers = NEW_MEMBERS, projectBefore = project as string | null } = {},
) =>
    analyzeTypeScriptSubclass({
        projectPath: 'project.ts',
        corePath: 'core.ts',
        importedName: 'default',
        projectSource: describeProject(project),
        projectSourceBefore: projectBefore === null ? null : describeProject(projectBefore),
        oldCoreSource: describeCore(oldMembers),
        newCoreSource: describeCore(newMembers),
        hunks: await diffCoreContents('core.ts', describeCore(oldMembers), describeCore(newMembers)),
    });

describe('a core member that changed', () => {
    it('is hidden by a project member that does not call super', async () => {
        const analysis = await analyze('init(): void { this.load(5); }');

        assert.equal(analysis.status, 'needs-port');
        assert.deepEqual(analysis.members, ['init']);
        assert.match(analysis.reason ?? '', /without calling super\.init\(\)/);
    });

    it('is left to the developer when the new core file cannot be parsed', async () => {
        const analysis = await analyze('init(): void { super.init(); }', {
            newMembers: 'init(): void { this.load(2); ]',
        });

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /The TypeScript file core\.ts \(new\) cannot be parsed/);
    });

    it('arrives when the project member calls super', async () => {
        assert.equal((await analyze('init(): void { super.init(); track(); }')).status, 'arrives');
    });

    it('is hidden when the project calls super only conditionally', async () => {
        assert.equal((await analyze('init(): void { if (a) { super.init(); } }')).status, 'needs-port');
    });

    it('arrives when the project does not override it', async () => {
        assert.equal((await analyze('load(page: number): void { request(page + 1); }')).status, 'arrives');
    });

    it('needs nothing when the project member already equals the new core member', async () => {
        assert.equal((await analyze('init(): void {\n    this.load(2);\n}')).status, 'arrives');
    });
});

describe('a core member whose parameters changed', () => {
    const oldMembers = 'load(): void { request(1); }';

    it('is hidden when the project calls super without the new required parameter', async () => {
        const analysis = await analyze('load(): void { super.load(); track(); }', {
            oldMembers,
            newMembers: 'load(page: number): void { request(page); }',
        });

        assert.equal(analysis.status, 'needs-port');
        assert.deepEqual(analysis.members, ['load']);
        assert.match(analysis.reason ?? '', /Core changed the parameters of "load"/);
    });

    it('is hidden when another project member calls it through super', async () => {
        const analysis = await analyze('init(): void { super.load(); }', {
            oldMembers: `init(): void {}\n${oldMembers}`,
            newMembers: 'init(): void {}\nload(page: number): void { request(page); }',
        });

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /calls super\.load\(\) \(line \d+\), but core changed the parameters/);
    });

    it('arrives when core only adds an optional parameter at the end', async () => {
        const analysis = await analyze('load(): void { super.load(); track(); }', {
            oldMembers,
            newMembers: 'load(page?: number): void { request(page ?? 1); }',
        });

        assert.equal(analysis.status, 'arrives');
    });
});

describe('a core member that was added', () => {
    const newMembers = `${OLD_MEMBERS}\nget size(): number { return 1; }`;
    const project = 'get size(): number { return 2; }';

    it('is an extension point the project uses when the project filled it later', async () => {
        assert.equal((await analyze(project, { newMembers, projectBefore: '' })).status, 'arrives');
    });

    it('is hidden when the project had a member of that name before', async () => {
        assert.equal((await analyze(project, { newMembers })).status, 'needs-port');
    });

    it('is hidden when the earlier project file is unknown', async () => {
        assert.equal((await analyze(project, { newMembers, projectBefore: null })).status, 'needs-port');
    });
});

describe('a core member that is gone', () => {
    it('is reported when the project still overrides it', async () => {
        const analysis = await analyze('load(page: number): void { super.load(page); }', {
            newMembers: 'init(): void { this.load(1); }',
        });

        assert.equal(analysis.status, 'needs-port');
        assert.match(analysis.reason ?? '', /"load" was removed from the core class/);
    });

    it('is reported with its new name when core renamed it', async () => {
        const analysis = await analyze('load(page: number): void { request(page + 1); }', {
            newMembers: 'init(): void { this.load(1); }\nloadPage(page: number): void { request(page); }',
        });

        assert.match(analysis.reason ?? '', /"load" was renamed to "loadPage"/);
    });

    it('is hidden when the project already declares the new name without calling super', async () => {
        const analysis = await analyze('loadPage(page: number): void { request(page + 1); }', {
            newMembers: 'init(): void { this.loadPage(1); }\nloadPage(page: number): void { request(page); }',
        });

        assert.equal(analysis.status, 'needs-port');
        assert.match(
            analysis.reason ?? '',
            /Core renamed "load" to "loadPage", and the project class already declares "loadPage"/,
        );
    });
});
