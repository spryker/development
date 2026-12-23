import type { Container, Root } from 'postcss';
import { findRejectedArguments } from './scss-mixin-call.mts';
import { readIncludeName, readMixinName } from './scss-statements.mts';

export const SCSS_PLACEMENTS = {
    redefinesOnly: 'redefines-only',
    redefinesAndIncludes: 'redefines-and-includes',
    includesAndAppends: 'includes-and-appends',
    coreNoMixin: 'core-no-mixin',
    unplaceable: 'unplaceable',
} as const;

export type ScssPlacement = (typeof SCSS_PLACEMENTS)[keyof typeof SCSS_PLACEMENTS];

interface ScssPlacementResult {
    placement: ScssPlacement;
    reason: string | null;
}

interface MixinInclude {
    name: string;
    callText: string;
    insideMixin: string | null;
}

interface MixinFacts {
    mixinNames: string[];
    signatures: ReadonlyMap<string, string[]>;
    includes: MixinInclude[];
    foreignTopLevelLabels: string[];
}

const ALLOWED_TOP_LEVEL_AT_RULES = ['include', 'import', 'use', 'forward', 'mixin'];

const collectMixinFacts = (root: Root): MixinFacts => {
    const signatures = new Map<string, string[]>();
    const includes: MixinInclude[] = [];

    const visit = (container: Container, insideMixin: string | null): void => {
        for (const node of container.nodes ?? []) {
            if (node.type === 'atrule' && node.name === 'mixin') {
                const name = readMixinName(node.params);

                signatures.set(name, [...(signatures.get(name) ?? []), node.params]);
                visit(node, name);

                continue;
            }

            if (node.type === 'atrule' && node.name === 'include') {
                includes.push({ name: readIncludeName(node.params), callText: node.params, insideMixin });
            }

            if (node.type === 'rule' || node.type === 'atrule') {
                visit(node, insideMixin);
            }
        }
    };

    visit(root, null);

    const foreignTopLevelLabels = root.nodes.flatMap((node) => {
        if (node.type === 'rule') {
            return ['rule'];
        }

        return node.type === 'atrule' && !ALLOWED_TOP_LEVEL_AT_RULES.includes(node.name) ? [`@${node.name}`] : [];
    });

    return { mixinNames: [...signatures.keys()], signatures, includes, foreignTopLevelLabels };
};

const unique = (names: readonly string[]): string[] => [...new Set(names)].sort();

const describeMixins = (names: readonly string[], role: string): string =>
    `${role} ${names.length === 1 ? 'mixin' : 'mixins'} ${names.map((name) => `"${name}"`).join(', ')}`;

const place = (placement: ScssPlacement, reason: string | null): ScssPlacementResult => ({ placement, reason });

const findRejectedInclude = (
    includes: readonly MixinInclude[],
    signatures: ReadonlyMap<string, string[]>,
): { name: string; problem: string } | null => {
    for (const { name, callText } of includes) {
        const problems = (signatures.get(name) ?? []).map((signature) => findRejectedArguments(signature, callText));
        const [problem] = problems;

        if (problem !== undefined && problem !== null && !problems.includes(null)) {
            return { name, problem };
        }
    }

    return null;
};

export const placeScssOverride = (project: Root, coreFrom: Root, coreTo: Root): ScssPlacementResult => {
    const projectFacts = collectMixinFacts(project);
    const newCoreFacts = collectMixinFacts(coreTo);
    const newCoreMixinNames = newCoreFacts.mixinNames;
    const coreMixinNames = unique([...collectMixinFacts(coreFrom).mixinNames, ...newCoreMixinNames]);

    if (coreMixinNames.length === 0) {
        return place(
            SCSS_PLACEMENTS.coreNoMixin,
            'The core file defines no mixin and the project file replaces it, so the core change does not reach it.',
        );
    }

    const redefinedNames = unique(projectFacts.mixinNames.filter((name) => coreMixinNames.includes(name)));
    const inheritedIncludes = projectFacts.includes.filter(
        ({ name }) => coreMixinNames.includes(name) && !redefinedNames.includes(name),
    );
    const includedNames = unique(inheritedIncludes.map(({ name }) => name));
    const vanishedNames = includedNames.filter((name) => !newCoreMixinNames.includes(name));

    if (vanishedNames.length > 0) {
        return place(
            SCSS_PLACEMENTS.unplaceable,
            `The project includes ${describeMixins(vanishedNames, 'the core')}, which the new core version no longer defines, ` +
                `so Sass stops with "Undefined mixin". Include the mixin core renamed it to, or define it in the project.`,
        );
    }

    const rejectedInclude = findRejectedInclude(inheritedIncludes, newCoreFacts.signatures);

    if (rejectedInclude !== null) {
        return place(
            SCSS_PLACEMENTS.unplaceable,
            `The project includes ${describeMixins([rejectedInclude.name], 'the core')} with arguments the new core version does not accept: ` +
                `${rejectedInclude.problem}, so Sass stops with an error. Change the include to the new arguments of the mixin.`,
        );
    }

    if (redefinedNames.length > 0) {
        const isIncluded = redefinedNames.some((name) =>
            projectFacts.includes.some((include) => include.name === name && include.insideMixin !== name),
        );
        const redefined = describeMixins(redefinedNames, 'the core');

        return isIncluded
            ? place(
                  SCSS_PLACEMENTS.redefinesAndIncludes,
                  `The project redefines ${redefined} and also includes it, so the core change to the mixin body does not reach it.`,
              )
            : place(
                  SCSS_PLACEMENTS.redefinesOnly,
                  `The project redefines ${redefined} instead of including it, so the core change does not reach it.`,
              );
    }

    if (includedNames.length === 0) {
        return place(
            SCSS_PLACEMENTS.unplaceable,
            `The core file defines ${describeMixins(coreMixinNames, 'the')}, ` +
                `but the project neither redefines nor includes ${coreMixinNames.length === 1 ? 'it' : 'them'}, so the form of the override cannot be placed.`,
        );
    }

    return projectFacts.foreignTopLevelLabels.length === 0
        ? place(SCSS_PLACEMENTS.includesAndAppends, null)
        : place(
              SCSS_PLACEMENTS.unplaceable,
              `The project includes ${describeMixins(includedNames, 'the core')} but also carries top-level statements of its own ` +
                  `(${unique(projectFacts.foreignTopLevelLabels).join(', ')}), so the form of the override cannot be placed.`,
          );
};
