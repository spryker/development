import type { DiffHunk } from '../analysis/core-differ.mts';
import type { ClassifiedHunk } from '../analysis/override-finding.mts';
import { OVERRIDE_STATUS } from '../analysis/override-status.mts';
import { collectClassMembers, findMemberKeysCoveringLines, type ClassMember } from './typescript-class-members.mts';
import { compareCoreMembers, type CoreMemberChanges } from './typescript-core-member-changes.mts';
import {
    DEFAULT_EXPORT_NAME,
    NEXT_ACTION_BY_HAND,
    findExportedClass,
    findPrimaryClass,
    parseTypeScript,
} from './typescript-source.mts';
import { findInheritedMemberUsages, findSuperUsages } from './typescript-super-usages.mts';
import type typescript from 'typescript';
import { toDisplayText } from '../display-text.mts';

interface TypeScriptSubclassInput {
    projectPath: string;
    corePath: string;
    importedName: string;
    projectSource: string;
    projectSourceBefore: string | null;
    oldCoreSource: string;
    newCoreSource: string;
    hunks: DiffHunk[];
}

interface TypeScriptAnalysis {
    status: typeof OVERRIDE_STATUS.needsPort | typeof OVERRIDE_STATUS.arrives;
    hunks: ClassifiedHunk[];
    members: string[];
    reason: string | null;
}

const markAllHunksAsNotReaching = (hunks: DiffHunk[]): ClassifiedHunk[] =>
    hunks.map((hunk) => ({ hunk, coreBlockNames: [], replacingBlockNames: [], reachesProject: false }));

const analyzeWithoutMembers = (hunks: DiffHunk[], reason: string): TypeScriptAnalysis => ({
    status: OVERRIDE_STATUS.needsPort,
    hunks: markAllHunksAsNotReaching(hunks),
    members: [],
    reason,
});

const quote = (text: string): string => `"${toDisplayText(text)}"`;

const collectHidingReasons = (
    projectMembers: ReadonlyMap<string, ClassMember>,
    projectFile: typescript.SourceFile,
    changes: CoreMemberChanges,
    newCoreMembers: ReadonlyMap<string, ClassMember>,
    isOwnExtensionPoint: (memberKey: string) => boolean,
): Map<string, string[]> => {
    const reasons = new Map<string, string[]>();
    const addReason = (key: string, reason: string): void => {
        reasons.set(key, [...(reasons.get(key) ?? []), reason]);
    };

    for (const member of projectMembers.values()) {
        if (newCoreMembers.get(member.key)?.shape === member.shape) {
            continue;
        }

        const usages = findSuperUsages(member, projectFile);
        const ownCalls = usages.filter((usage) => usage.isCall && usage.targetKey === member.key);
        const isReplacingCoreMember = !isOwnExtensionPoint(member.key) && !ownCalls.some((call) => !call.isConditional);

        if (changes.changedKeys.has(member.key) && isReplacingCoreMember) {
            addReason(
                member.key,
                ownCalls.length === 0
                    ? `Member ${quote(member.key)} is changed in core, and the project overrides it without calling super.${toDisplayText(member.name)}().`
                    : `Member ${quote(member.key)} is changed in core, and the project calls super.${toDisplayText(member.name)}() only conditionally (line ${ownCalls[0].line}).`,
            );
        } else if (changes.removedKeys.has(member.key)) {
            addReason(
                member.key,
                `Member ${quote(member.key)} was removed from the core class, so core no longer calls the project member of that name.`,
            );
        } else if (changes.renamedFromKeys.has(member.key) && isReplacingCoreMember) {
            addReason(
                member.key,
                `Core renamed ${quote(changes.renamedFromKeys.get(member.key)!)} to ${quote(member.key)}, and the project class already declares ${quote(member.key)} without calling super.${toDisplayText(member.name)}(), so the project member now replaces the core one.`,
            );
        } else if (changes.renamedKeys.has(member.key)) {
            addReason(
                member.key,
                `Member ${quote(member.key)} was renamed to ${quote(changes.renamedKeys.get(member.key)!)} in core, so core no longer calls the project member of the old name.`,
            );
        }

        if (changes.parameterChangedKeys.has(member.key)) {
            addReason(
                member.key,
                `Core changed the parameters of ${quote(member.key)}, and the project declares this member, so its parameters and its super.${toDisplayText(member.name)}() calls may no longer match.`,
            );
        }

        for (const usage of usages) {
            if (changes.parameterChangedKeys.has(usage.targetKey) && usage.isCall && usage.targetKey !== member.key) {
                addReason(
                    usage.targetKey,
                    `Member ${quote(member.key)} of the project calls super.${toDisplayText(usage.targetName)}() (line ${usage.line}), but core changed the parameters of that member.`,
                );
            }

            if (changes.removedKeys.has(usage.targetKey) || changes.renamedKeys.has(usage.targetKey)) {
                const renamedTo = changes.renamedKeys.get(usage.targetKey);

                addReason(
                    usage.targetKey,
                    `Member ${quote(member.key)} of the project uses super.${toDisplayText(usage.targetName)} (line ${usage.line}), but core ${renamedTo === undefined ? 'removed that member' : `renamed it to ${quote(renamedTo)}`}.`,
                );
            }
        }

        for (const usage of findInheritedMemberUsages(member, projectFile)) {
            const isGoneFromCore = changes.removedKeys.has(usage.targetKey) || changes.renamedKeys.has(usage.targetKey);

            if (changes.parameterChangedKeys.has(usage.targetKey) && !projectMembers.has(usage.targetKey)) {
                addReason(
                    usage.targetKey,
                    `Member ${quote(member.key)} of the project uses this.${toDisplayText(usage.targetName)} (line ${usage.line}), but core changed the parameters of that member.`,
                );
            }

            if (isGoneFromCore && !projectMembers.has(usage.targetKey)) {
                const renamedTo = changes.renamedKeys.get(usage.targetKey);

                addReason(
                    usage.targetKey,
                    `Member ${quote(member.key)} of the project uses this.${toDisplayText(usage.targetName)} (line ${usage.line}), but core ${renamedTo === undefined ? 'removed that member' : `renamed it to ${quote(renamedTo)}`}.`,
                );
            }
        }
    }

    return reasons;
};

const classifyHunks = (
    hunks: DiffHunk[],
    oldMembers: ReadonlyMap<string, ClassMember>,
    newMembers: ReadonlyMap<string, ClassMember>,
    hidingKeys: ReadonlySet<string>,
): ClassifiedHunk[] =>
    hunks.map((hunk) => {
        const coreBlockNames = [
            ...new Set([
                ...findMemberKeysCoveringLines(oldMembers, hunk.removedLineNumbers),
                ...findMemberKeysCoveringLines(newMembers, hunk.addedLineNumbers),
            ]),
        ];
        const replacingBlockNames = coreBlockNames.filter((key) => hidingKeys.has(key));

        return { hunk, coreBlockNames, replacingBlockNames, reachesProject: replacingBlockNames.length === 0 };
    });

const createExtensionPointCheck = (
    { projectPath, projectSourceBefore }: TypeScriptSubclassInput,
    oldCoreMembers: ReadonlyMap<string, ClassMember>,
): ((memberKey: string) => boolean) => {
    const projectBefore =
        projectSourceBefore === null ? null : parseTypeScript(`${projectPath} (old)`, projectSourceBefore);
    const classBefore = projectBefore === null ? null : findPrimaryClass(projectBefore.sourceFile);

    if (projectBefore === null || projectBefore.firstError !== null || classBefore === null) {
        return () => false;
    }

    const membersBefore = collectClassMembers(classBefore, projectBefore.sourceFile);

    return (memberKey) => !oldCoreMembers.has(memberKey) && !membersBefore.has(memberKey);
};

const describeExportedClass = (importedName: string): string =>
    importedName === DEFAULT_EXPORT_NAME ? 'default-exported class' : `exported class ${quote(importedName)}`;

export const analyzeTypeScriptSubclass = (input: TypeScriptSubclassInput): TypeScriptAnalysis => {
    const project = parseTypeScript(input.projectPath, input.projectSource);
    const oldCore = parseTypeScript(`${input.corePath} (old)`, input.oldCoreSource);
    const newCore = parseTypeScript(`${input.corePath} (new)`, input.newCoreSource);
    const unparsable = [
        { path: `${input.corePath} (old)`, parsed: oldCore },
        { path: `${input.corePath} (new)`, parsed: newCore },
    ].find(({ parsed }) => parsed.firstError !== null);

    if (unparsable !== undefined) {
        return analyzeWithoutMembers(
            input.hunks,
            `The TypeScript file ${unparsable.path} cannot be parsed (${unparsable.parsed.firstError}), so the members of the class cannot be compared. ` +
                `Treated as needs-port. Fix the syntax of the file and run the report again, or compare the core diff by hand.`,
        );
    }

    const oldCoreClass = findExportedClass(oldCore.sourceFile, input.importedName);
    const newCoreClass = findExportedClass(newCore.sourceFile, input.importedName);
    const missingCoreSide = oldCoreClass === null ? 'old' : newCoreClass === null ? 'new' : null;

    if (missingCoreSide !== null) {
        return analyzeWithoutMembers(
            input.hunks,
            `The ${missingCoreSide} version of the core file ${input.corePath} declares no ${describeExportedClass(input.importedName)}, ` +
                `so the members of the class ${input.projectPath} extends cannot be compared. Treated as needs-port. ${NEXT_ACTION_BY_HAND}`,
        );
    }

    const oldMembers = collectClassMembers(oldCoreClass!, oldCore.sourceFile);
    const newMembers = collectClassMembers(newCoreClass!, newCore.sourceFile);
    const reasons = collectHidingReasons(
        collectClassMembers(findPrimaryClass(project.sourceFile)!, project.sourceFile),
        project.sourceFile,
        compareCoreMembers(oldMembers, newMembers),
        newMembers,
        createExtensionPointCheck(input, oldMembers),
    );
    const members = [...reasons.keys()].sort();

    return {
        status: members.length === 0 ? OVERRIDE_STATUS.arrives : OVERRIDE_STATUS.needsPort,
        hunks: classifyHunks(input.hunks, oldMembers, newMembers, new Set(members)),
        members,
        reason: members.length === 0 ? null : members.flatMap((key) => reasons.get(key)!).join(' '),
    };
};
