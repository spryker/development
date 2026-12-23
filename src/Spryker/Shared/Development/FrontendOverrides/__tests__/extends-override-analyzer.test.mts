import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { diffCoreContents } from '../analysis/core-differ.mts';
import { analyzeExtendsOverride, doesAnalysisReachProject } from '../twig/extends-override-analyzer.mts';
import type { TwigAssignmentStructure, TwigBlockStructure, TwigTemplateStructure } from '../twig/twig-structure.mts';

type BlockTraits = Partial<TwigBlockStructure> & Pick<TwigBlockStructure, 'name' | 'firstLine' | 'lastLine'>;
type AssignmentTraits = Pick<TwigAssignmentStructure, 'variable' | 'firstLine' | 'parentBlock'> &
    Partial<TwigAssignmentStructure>;

const describeTemplate = (
    blocks: BlockTraits[],
    assignments: AssignmentTraits[] = [],
    error: string | null = null,
): TwigTemplateStructure => ({
    id: 'template',
    extendsTemplate: null,
    extendsNamespace: null,
    blocks: blocks.map((block) => ({
        parentBlock: null,
        scope: 'template',
        embedded: false,
        declaredConditionally: false,
        callsParent: false,
        callsParentConditionally: false,
        callsBlockFunction: [],
        readsVariables: [],
        ...block,
    })),
    assignments: assignments.map((assignment) => ({
        lastLine: assignment.firstLine,
        readsItself: false,
        ...assignment,
    })),
    error,
});

const OLD_SOURCE = '{% block body %}\n    {% block title %}\n        old\n    {% endblock %}\n{% endblock %}\n';
const NEW_SOURCE = '{% block body %}\n    {% block title %}\n        new\n    {% endblock %}\n{% endblock %}\n';
const CORE = describeTemplate([
    { name: 'body', firstLine: 1, lastLine: 5 },
    { name: 'title', firstLine: 2, lastLine: 4, parentBlock: 'body' },
]);

const analyzeTitleChange = async (project: TwigTemplateStructure) =>
    analyzeExtendsOverride({
        projectSource: '',
        project,
        projectBefore: project,
        oldCore: CORE,
        newCore: CORE,
        hunks: await diffCoreContents('core.twig', OLD_SOURCE, NEW_SOURCE),
    });

describe('a core change inside a block', () => {
    it('is hidden by a project block that does not call parent()', async () => {
        const analysis = await analyzeTitleChange(describeTemplate([{ name: 'title', firstLine: 2, lastLine: 4 }]));

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.deepEqual(analysis.hunks[0].replacingBlockNames, ['title']);
        assert.match(analysis.reason ?? '', /Block "title" is replaced by the project without calling parent\(\)/);
    });

    it('arrives when the project block calls parent()', async () => {
        const project = describeTemplate([{ name: 'title', firstLine: 2, lastLine: 4, callsParent: true }]);

        assert.equal(doesAnalysisReachProject(await analyzeTitleChange(project)), true);
    });

    it('is hidden by a replaced outer block', async () => {
        const analysis = await analyzeTitleChange(describeTemplate([{ name: 'body', firstLine: 2, lastLine: 4 }]));

        assert.deepEqual(analysis.hunks[0].replacingBlockNames, ['body']);
    });

    it('arrives when the replaced outer block renders the inner block with block()', async () => {
        const project = describeTemplate([{ name: 'body', firstLine: 2, lastLine: 4, callsBlockFunction: ['title'] }]);

        assert.equal(doesAnalysisReachProject(await analyzeTitleChange(project)), true);
    });

    it('arrives when the replaced outermost block renders a block that lies two levels deeper', async () => {
        const core = describeTemplate([
            { name: 'body', firstLine: 1, lastLine: 5 },
            { name: 'content', firstLine: 1, lastLine: 5, parentBlock: 'body' },
            { name: 'title', firstLine: 2, lastLine: 4, parentBlock: 'content' },
        ]);
        const project = describeTemplate([{ name: 'body', firstLine: 2, lastLine: 4, callsBlockFunction: ['title'] }]);
        const analysis = analyzeExtendsOverride({
            projectSource: '',
            project,
            projectBefore: project,
            oldCore: core,
            newCore: core,
            hunks: await diffCoreContents('core.twig', OLD_SOURCE, NEW_SOURCE),
        });

        assert.equal(doesAnalysisReachProject(analysis), true);
    });

    it('is left to the developer when a template cannot be tokenised', async () => {
        const analysis = await analyzeTitleChange(describeTemplate([], [], 'Template "a" cannot be tokenised.'));

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /cannot decide: Template "a" cannot be tokenised/);
    });
});

describe('a block that core added inside the span', () => {
    const oldSource = '{% block body %}\n{% endblock %}\n';
    const newSource = '{% block body %}\n    {% block note %}\n        text\n    {% endblock %}\n{% endblock %}\n';
    const oldCore = describeTemplate([{ name: 'body', firstLine: 1, lastLine: 2 }]);
    const newCore = describeTemplate([
        { name: 'body', firstLine: 1, lastLine: 5 },
        { name: 'note', firstLine: 2, lastLine: 4, parentBlock: 'body' },
    ]);
    const project = describeTemplate([{ name: 'note', firstLine: 3, lastLine: 5 }]);
    const analyze = async (projectBefore: TwigTemplateStructure | null) =>
        analyzeExtendsOverride({
            projectSource: '',
            project,
            projectBefore,
            oldCore,
            newCore,
            hunks: await diffCoreContents('core.twig', oldSource, newSource),
        });

    it('is an extension point the project uses when the project filled it later', async () => {
        const analysis = await analyze(describeTemplate([]));

        assert.equal(doesAnalysisReachProject(analysis), true);
        assert.equal(analysis.reason, null);
    });

    it('is hidden when the project had a block of that name before', async () => {
        assert.equal(doesAnalysisReachProject(await analyze(project)), false);
    });

    it('is hidden when the earlier project file is unknown', async () => {
        assert.equal(doesAnalysisReachProject(await analyze(null)), false);
    });
});

describe('a variable that core changed', () => {
    const oldSource = '{% set size = 1 %}\n{% block body %}\n{% endblock %}\n';
    const newSource = '{% set size = 2 %}\n{% block body %}\n{% endblock %}\n';
    const createCore = (assignments: AssignmentTraits[]): TwigTemplateStructure =>
        describeTemplate([{ name: 'body', firstLine: 2, lastLine: 3, readsVariables: ['size'] }], assignments);
    const core = createCore([{ variable: 'size', firstLine: 1, parentBlock: null }]);
    const project = describeTemplate(
        [{ name: 'body', firstLine: 2, lastLine: 5, callsParent: true }],
        [{ variable: 'size', firstLine: 3, parentBlock: 'body' }],
    );

    it('is hidden when the project sets it again', async () => {
        const analysis = analyzeExtendsOverride({
            projectSource: '',
            project,
            projectBefore: describeTemplate([]),
            oldCore: core,
            newCore: core,
            hunks: await diffCoreContents('core.twig', oldSource, newSource),
        });

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /sets the variable "size" again \(line 3\)/);
    });

    it('arrives when core introduced the variable and the project set it later', async () => {
        const analysis = analyzeExtendsOverride({
            projectSource: '',
            project,
            projectBefore: describeTemplate([]),
            oldCore: createCore([]),
            newCore: core,
            hunks: await diffCoreContents('core.twig', oldSource, newSource),
        });

        assert.equal(doesAnalysisReachProject(analysis), true);
    });
});

describe('a key that core changed in a variable the project merges into', () => {
    const oldSource = '{% set options = {size: 1} %}\n{% block body %}\n{% endblock %}\n';
    const newSource = '{% set options = {size: 2} %}\n{% block body %}\n{% endblock %}\n';
    const core = describeTemplate(
        [{ name: 'body', firstLine: 2, lastLine: 3, readsVariables: ['options'] }],
        [{ variable: 'options', firstLine: 1, parentBlock: null }],
    );
    const analyze = async (mergedKey: string) =>
        analyzeExtendsOverride({
            projectSource: `{% extends 'core' %}\n{% block body %}\n{% set options = options | merge({${mergedKey}: 1}) %}\n{{ parent() }}\n{% endblock %}\n`,
            project: describeTemplate(
                [{ name: 'body', firstLine: 2, lastLine: 5, callsParent: true }],
                [{ variable: 'options', firstLine: 3, parentBlock: 'body', readsItself: true }],
            ),
            projectBefore: describeTemplate([]),
            oldCore: core,
            newCore: core,
            hunks: await diffCoreContents('core.twig', oldSource, newSource),
        });

    it('is hidden when the project sets the same key again', async () => {
        const analysis = await analyze('size');

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /sets the variable "options" again \(line 3\)/);
    });

    it('arrives when the project merges another key', async () => {
        assert.equal(doesAnalysisReachProject(await analyze('color')), true);
    });
});

describe('a core line that holds a whole inner block', () => {
    const describeSource = (type: string, label: string): string =>
        `{% block body %}\n<button {% block attrs %}type="${type}"{% endblock %}>${label}</button>\n{% endblock %}\n`;
    const core = describeTemplate([
        { name: 'body', firstLine: 1, lastLine: 3 },
        { name: 'attrs', firstLine: 2, lastLine: 2, parentBlock: 'body' },
    ]);
    const analyze = async (newSource: string) =>
        analyzeExtendsOverride({
            projectSource: '',
            project: describeTemplate([{ name: 'body', firstLine: 2, lastLine: 2, callsBlockFunction: ['attrs'] }]),
            projectBefore: describeTemplate([]),
            oldCore: core,
            newCore: core,
            hunks: await diffCoreContents('core.twig', describeSource('submit', 'Buy'), newSource),
        });

    it('is hidden when the change also reaches past the inner block the project calls', async () => {
        const analysis = await analyze(describeSource('button', 'Add to cart'));

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.deepEqual(analysis.hunks[0].replacingBlockNames, ['body']);
    });

    it('arrives when the change stays inside the inner block the project calls', async () => {
        assert.equal(doesAnalysisReachProject(await analyze(describeSource('button', 'Buy'))), true);
    });
});

describe('a core change that the project block renders only in some cases', () => {
    it('is left to the developer when the project block calls parent() only conditionally', async () => {
        const analysis = await analyzeTitleChange(
            describeTemplate([{ name: 'title', firstLine: 2, lastLine: 4, callsParentConditionally: true }]),
        );

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(
            analysis.reason ?? '',
            /Block "title" is replaced by the project and calls parent\(\) only conditionally/,
        );
    });

    it('is left to the developer when the replaced outer block renders a block by a computed name', async () => {
        const analysis = await analyzeTitleChange(
            describeTemplate([{ name: 'body', firstLine: 2, lastLine: 4, callsBlockFunction: [null] }]),
        );

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /Block "body" .*renders blocks with block\(\) whose name is computed/);
    });

    it('is left to the developer when the project declares the changed block only under a condition', async () => {
        const analysis = await analyzeTitleChange(
            describeTemplate([
                { name: 'body', firstLine: 1, lastLine: 7 },
                {
                    name: 'title',
                    firstLine: 3,
                    lastLine: 5,
                    parentBlock: 'body',
                    declaredConditionally: true,
                    callsParent: true,
                },
            ]),
        );

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /renders the block "title" that holds the change only conditionally/);
    });
});

describe('a core change in a template that extends another core template', () => {
    const extendLayout = (structure: TwigTemplateStructure): TwigTemplateStructure => ({
        ...structure,
        extendsTemplate: '@ShopUi/templates/page-layout-main/page-layout-main.twig',
        extendsNamespace: 'ShopUi',
    });
    const analyzeInherited = async (core: TwigTemplateStructure, project: TwigTemplateStructure) =>
        analyzeExtendsOverride({
            projectSource: '',
            project,
            projectBefore: project,
            oldCore: core,
            newCore: core,
            hunks: await diffCoreContents('core.twig', OLD_SOURCE, NEW_SOURCE),
        });
    const coreWithCaller = describeTemplate([
        { name: 'header', firstLine: 1, lastLine: 1, callsBlockFunction: ['title'] },
        { name: 'title', firstLine: 2, lastLine: 4 },
    ]);

    it('is hidden by a project block that replaces the core block rendering it with block()', async () => {
        const analysis = await analyzeInherited(
            extendLayout(coreWithCaller),
            describeTemplate([{ name: 'header', firstLine: 2, lastLine: 3 }]),
        );

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /Block "header" .*does not render the block "title" that holds the change/);
    });

    it('arrives when the project block that replaces the caller calls parent()', async () => {
        const analysis = await analyzeInherited(
            extendLayout(coreWithCaller),
            describeTemplate([{ name: 'header', firstLine: 2, lastLine: 3, callsParent: true }]),
        );

        assert.equal(doesAnalysisReachProject(analysis), true);
    });

    it('follows no block() caller when the core template extends nothing', async () => {
        const analysis = await analyzeInherited(
            coreWithCaller,
            describeTemplate([{ name: 'header', firstLine: 2, lastLine: 3 }]),
        );

        assert.equal(doesAnalysisReachProject(analysis), true);
    });

    it('is left to the developer when the project replaces an inherited block that encloses the change', async () => {
        const analysis = await analyzeInherited(
            extendLayout(describeTemplate([{ name: 'title', firstLine: 2, lastLine: 4 }])),
            describeTemplate([{ name: 'body', firstLine: 2, lastLine: 3 }]),
        );

        assert.equal(doesAnalysisReachProject(analysis), false);
        assert.match(analysis.reason ?? '', /inherits this block from the template it extends/);
    });
});
