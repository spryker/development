import {
    CORE_CHANGE_PRESENCE,
    combinePresences,
    isSameText,
    judgeHunks,
    type CoreChangePresence,
} from './core-change-presence.mts';
import { OverrideReportError } from '../errors.mts';
import type { DiffHunk } from './core-differ.mts';
import {
    analyzeExtendsOverride,
    collectReplacingBlockNames,
    doesAnalysisReachProject,
} from '../twig/extends-override-analyzer.mts';
import type { ClassifiedHunk, OverrideFinding } from './override-finding.mts';
import {
    OVERRIDE_FORMS,
    OVERRIDE_STATUS,
    type CountedOnlyStatus,
    type ListedStatus,
    type OverrideForm,
} from './override-status.mts';
import type { OverrideEntry } from '../scan/override-types.mts';
import { analyzeScssOverride } from '../scss/scss-override-analyzer.mts';
import type { ScssFindingDetails } from '../scss/scss-finding-details.mts';
import { mergesCleanly } from '../history/three-way-merger.mts';
import type { TwigTemplateStructure } from '../twig/twig-structure.mts';
import type { TypeScriptOverrideDescription } from '../typescript/typescript-override-form.mts';
import { analyzeTypeScriptSubclass } from '../typescript/typescript-subclass-analyzer.mts';

const MESSAGE_REMOVED_CORE_CHANGED = 'the core file changed in the span';
const MESSAGE_REMOVED_CORE_UNCHANGED = 'the core file did not change in the span';
const MESSAGE_REMOVED_WITH_CORE_FILE = 'the core file was removed in the span too';
const MESSAGE_PORTED_BEFORE_UPDATE = 'The project file already contained the core change before the update.';
const MESSAGE_PORTED_AFTER_UPDATE = 'The project file received the core change after the update.';
const MESSAGE_NOT_APPLICABLE =
    'The project file does not have the core code this change replaces or removes, so there is nothing to port.';
const FORMS_JUDGED_BY_LINES: readonly OverrideForm[] = [
    OVERRIDE_FORMS.fullCopy,
    OVERRIDE_FORMS.extends,
    OVERRIDE_FORMS.ts,
    OVERRIDE_FORMS.tsRegistration,
    OVERRIDE_FORMS.tsStandaloneCopy,
];
const STATUSES_WITHOUT_THE_CHANGE: readonly ListedStatus[] = [OVERRIDE_STATUS.needsPort, OVERRIDE_STATUS.notApplicable];

export interface EntryContents {
    projectFrom: string | null;
    projectTo: string | null;
    coreFrom: string | null;
    coreTo: string | null;
}

export interface ExtendsStructures {
    project: TwigTemplateStructure;
    projectBefore: TwigTemplateStructure | null;
    oldCore: TwigTemplateStructure;
    newCore: TwigTemplateStructure;
}

export interface OverrideSubject {
    entry: OverrideEntry;
    kind: OverrideForm;
    warnings: string[];
    typeScript: TypeScriptOverrideDescription | null;
}

export interface ChangedCoreCase extends OverrideSubject {
    contents: EntryContents;
    hunks: DiffHunk[];
}

export type EntryOutcome = { countedStatus: CountedOnlyStatus } | { finding: OverrideFinding };

type ChangedCoreClassifier = (
    changedCase: ChangedCoreCase,
    extendsStructures: ExtendsStructures | null,
) => Promise<OverrideFinding>;

export type PreparedEntry = { outcome: EntryOutcome } | { pending: ChangedCoreCase };

interface FindingParts {
    hunks?: ClassifiedHunk[];
    mergesCleanly?: boolean | null;
    projectFileChanged?: boolean;
    message?: string | null;
    blocks?: string[];
    members?: string[];
    scss?: ScssFindingDetails;
}

export const findStatusWithoutContents = (entry: OverrideEntry): CountedOnlyStatus | null => {
    if (!entry.isPackageChanged) {
        return OVERRIDE_STATUS.coreUnchanged;
    }

    return entry.existsAt.from ? null : OVERRIDE_STATUS.overrideAdded;
};

const READABLE_VERSION_PATTERN = /^[\w.+~^@\/-]{1,64}$/;
const UNREADABLE_VERSION = 'unreadable-version';

const describeVersion = (version: string | undefined): string | null =>
    version === undefined ? null : READABLE_VERSION_PATTERN.test(version) ? version : UNREADABLE_VERSION;

const createFinding = (subject: OverrideSubject, status: ListedStatus, parts: FindingParts = {}): OverrideFinding => ({
    projectPath: subject.entry.projectPath,
    corePath: subject.entry.corePath,
    packageName: subject.entry.packageName,
    previousPackageName:
        subject.entry.coreFrom.packageName === subject.entry.packageName ? null : subject.entry.coreFrom.packageName,
    versionFrom: describeVersion(subject.entry.packages.from?.version),
    versionTo: describeVersion(subject.entry.packages.to?.version),
    kind: subject.kind,
    status,
    blocks: parts.blocks ?? [],
    members: parts.members ?? [],
    scss: parts.scss ?? null,
    hunks: parts.hunks ?? [],
    mergesCleanly: parts.mergesCleanly ?? null,
    projectFileChanged: parts.projectFileChanged ?? false,
    message: parts.message ?? null,
    warnings: subject.warnings,
});

const markAllHunks = (hunks: DiffHunk[], reachesProject: boolean): ClassifiedHunk[] =>
    hunks.map((hunk) => ({ hunk, coreBlockNames: [], replacingBlockNames: [], reachesProject }));

const isProjectFileChanged = (contents: EntryContents): boolean => contents.projectTo !== contents.projectFrom;

export const readCurrentProjectSource = (contents: EntryContents): string =>
    contents.projectTo ?? contents.projectFrom ?? '';

export const readProjectSourceBefore = (contents: EntryContents): string | null => contents.projectFrom;

const classifyFullCopy: ChangedCoreClassifier = async (changedCase) => {
    const { contents, hunks } = changedCase;

    return createFinding(changedCase, OVERRIDE_STATUS.needsPort, {
        hunks: markAllHunks(hunks, false),
        mergesCleanly: await mergesCleanly(
            readCurrentProjectSource(contents),
            contents.coreFrom ?? '',
            contents.coreTo ?? '',
        ),
        projectFileChanged: isProjectFileChanged(contents),
        message:
            changedCase.typeScript !== null && 'problem' in changedCase.typeScript
                ? changedCase.typeScript.problem
                : null,
    });
};

const classifyExtends: ChangedCoreClassifier = async (changedCase, extendsStructures) => {
    if (extendsStructures === null) {
        throw new OverrideReportError(
            `The block structure of ${changedCase.entry.projectPath} and of its core template ${changedCase.entry.corePath} ` +
                `was not collected before the entry was judged. This is a defect of the overrides report; ` +
                `run it again with --format=json and report the entry.`,
        );
    }

    const analysis = analyzeExtendsOverride({
        ...extendsStructures,
        projectSource: readCurrentProjectSource(changedCase.contents),
        hunks: changedCase.hunks,
    });

    return createFinding(
        changedCase,
        doesAnalysisReachProject(analysis) ? OVERRIDE_STATUS.arrives : OVERRIDE_STATUS.needsPort,
        {
            hunks: analysis.hunks,
            projectFileChanged: isProjectFileChanged(changedCase.contents),
            message: analysis.reason,
            blocks: collectReplacingBlockNames(analysis.hunks),
        },
    );
};

const classifyTypeScriptSubclass: ChangedCoreClassifier = async (changedCase) => {
    const { typeScript, contents, entry, hunks } = changedCase;

    if (typeScript === null || !('importedName' in typeScript)) {
        throw new OverrideReportError(
            `The base class of ${entry.projectPath} was not resolved before the entry was judged. ` +
                `This is a defect of the overrides report; run it again with --format=json and report the entry.`,
        );
    }

    const analysis = analyzeTypeScriptSubclass({
        projectPath: entry.projectPath,
        corePath: entry.corePath,
        importedName: typeScript.importedName,
        projectSource: readCurrentProjectSource(contents),
        projectSourceBefore: readProjectSourceBefore(contents),
        oldCoreSource: contents.coreFrom ?? '',
        newCoreSource: contents.coreTo ?? '',
        hunks,
    });

    return createFinding(changedCase, analysis.status, {
        hunks: analysis.hunks,
        projectFileChanged: isProjectFileChanged(contents),
        message: analysis.reason,
        members: analysis.members,
    });
};

const classifyScss: ChangedCoreClassifier = async (changedCase) => {
    const { contents, entry, hunks } = changedCase;
    const analysis = analyzeScssOverride({
        projectPath: entry.projectPath,
        corePath: entry.corePath,
        projectSource: readCurrentProjectSource(contents),
        oldCoreSource: contents.coreFrom ?? '',
        newCoreSource: contents.coreTo ?? '',
        hunks,
    });

    const finding = createFinding(changedCase, analysis.status, {
        hunks: analysis.hunks,
        projectFileChanged: isProjectFileChanged(contents),
        message: analysis.reason,
        scss: analysis.details,
    });

    return analysis.judgePresence === null ? finding : settlePresence(finding, contents, analysis.judgePresence);
};

const CHANGED_CORE_CLASSIFIERS: Record<OverrideForm, ChangedCoreClassifier> = {
    [OVERRIDE_FORMS.fullCopy]: classifyFullCopy,
    [OVERRIDE_FORMS.extends]: classifyExtends,
    [OVERRIDE_FORMS.scss]: classifyScss,
    [OVERRIDE_FORMS.ts]: classifyFullCopy,
    [OVERRIDE_FORMS.tsRegistration]: classifyFullCopy,
    [OVERRIDE_FORMS.tsStandaloneCopy]: classifyFullCopy,
    [OVERRIDE_FORMS.tsSubclass]: classifyTypeScriptSubclass,
};

const describePort = (contents: EntryContents, isPortedInto: (projectSource: string) => boolean): string =>
    contents.projectFrom !== null && isPortedInto(contents.projectFrom)
        ? MESSAGE_PORTED_BEFORE_UPDATE
        : MESSAGE_PORTED_AFTER_UPDATE;

const markAlreadyPorted = (
    finding: OverrideFinding,
    contents: EntryContents,
    isPortedInto: (projectSource: string) => boolean,
): OverrideFinding => ({
    ...finding,
    status: OVERRIDE_STATUS.alreadyPorted,
    hunks: finding.hunks.map((classifiedHunk) => ({ ...classifiedHunk, reachesProject: true })),
    mergesCleanly: null,
    blocks: [],
    members: [],
    projectFileChanged: isProjectFileChanged(contents),
    message: describePort(contents, isPortedInto),
});

const markNotApplicable = (finding: OverrideFinding): OverrideFinding => ({
    ...finding,
    status: OVERRIDE_STATUS.notApplicable,
    mergesCleanly: null,
    message: MESSAGE_NOT_APPLICABLE,
});

const settlePresence = (
    finding: OverrideFinding,
    contents: EntryContents,
    judgePresence: (projectSource: string) => CoreChangePresence,
): OverrideFinding => {
    switch (judgePresence(readCurrentProjectSource(contents))) {
        case CORE_CHANGE_PRESENCE.notApplicable:
            return markNotApplicable(finding);
        case CORE_CHANGE_PRESENCE.held:
            return markAlreadyPorted(
                finding,
                contents,
                (projectSource) => judgePresence(projectSource) !== CORE_CHANGE_PRESENCE.pending,
            );
        default:
            return finding;
    }
};

export const finishChangedCore = async (
    changedCase: ChangedCoreCase,
    extendsStructures: ExtendsStructures | null,
): Promise<OverrideFinding> => {
    const { contents } = changedCase;
    const isSameAsNewCore = (projectSource: string): boolean => isSameText(projectSource, contents.coreTo ?? '');
    const finding = await CHANGED_CORE_CLASSIFIERS[changedCase.kind](changedCase, extendsStructures);

    if (STATUSES_WITHOUT_THE_CHANGE.includes(finding.status) && isSameAsNewCore(readCurrentProjectSource(contents))) {
        return markAlreadyPorted(finding, contents, isSameAsNewCore);
    }

    if (finding.status !== OVERRIDE_STATUS.needsPort || !FORMS_JUDGED_BY_LINES.includes(changedCase.kind)) {
        return finding;
    }

    const unreachedHunks = finding.hunks.filter((hunk) => !hunk.reachesProject);

    if (unreachedHunks.length === 0) {
        return finding;
    }

    const judge = (projectSource: string) => judgeHunks(unreachedHunks, projectSource, contents.coreTo ?? '');
    const settledFinding = settlePresence(finding, contents, (projectSource) => combinePresences(judge(projectSource)));

    if (settledFinding.status !== OVERRIDE_STATUS.needsPort) {
        return settledFinding;
    }

    const presences = judge(readCurrentProjectSource(contents));
    const pendingHunks = unreachedHunks.filter((_, index) => presences[index] === CORE_CHANGE_PRESENCE.pending);

    return {
        ...settledFinding,
        hunks: finding.hunks.map((hunk) =>
            hunk.reachesProject ? hunk : { ...hunk, presence: presences[unreachedHunks.indexOf(hunk)] },
        ),
        blocks: collectReplacingBlockNames(pendingHunks),
    };
};

const classifyRemovedOverride = (
    subject: OverrideSubject,
    contents: EntryContents,
    hunks: DiffHunk[],
): EntryOutcome => {
    if (contents.coreTo === null) {
        return {
            finding: createFinding(subject, OVERRIDE_STATUS.overrideRemoved, {
                projectFileChanged: isProjectFileChanged(contents),
                message: MESSAGE_REMOVED_WITH_CORE_FILE,
            }),
        };
    }

    return {
        finding: createFinding(subject, OVERRIDE_STATUS.overrideRemoved, {
            hunks: markAllHunks(hunks, true),
            projectFileChanged: isProjectFileChanged(contents),
            message: hunks.length === 0 ? MESSAGE_REMOVED_CORE_UNCHANGED : MESSAGE_REMOVED_CORE_CHANGED,
        }),
    };
};

type PresenceStatus =
    | typeof OVERRIDE_STATUS.overrideAdded
    | typeof OVERRIDE_STATUS.overrideRemoved
    | typeof OVERRIDE_STATUS.coreFileRemoved;

const findPresenceStatus = (contents: EntryContents): PresenceStatus | null => {
    if (contents.projectFrom === null || contents.coreFrom === null) {
        return OVERRIDE_STATUS.overrideAdded;
    }

    if (contents.coreTo === null) {
        return contents.projectTo === null ? OVERRIDE_STATUS.overrideRemoved : OVERRIDE_STATUS.coreFileRemoved;
    }

    return contents.projectTo === null ? OVERRIDE_STATUS.overrideRemoved : null;
};

export const doesNeedCoreDiff = (contents: EntryContents): boolean => {
    const presenceStatus = findPresenceStatus(contents);

    return presenceStatus === null || (presenceStatus === OVERRIDE_STATUS.overrideRemoved && contents.coreTo !== null);
};

export const prepareEntry = (
    subject: OverrideSubject,
    contents: EntryContents,
    coreHunks: DiffHunk[],
): PreparedEntry => {
    const presenceStatus = findPresenceStatus(contents);

    if (presenceStatus === OVERRIDE_STATUS.overrideRemoved) {
        return { outcome: classifyRemovedOverride(subject, contents, coreHunks) };
    }

    if (presenceStatus === OVERRIDE_STATUS.overrideAdded) {
        return { outcome: { countedStatus: OVERRIDE_STATUS.overrideAdded } };
    }

    if (presenceStatus !== null) {
        return {
            outcome: {
                finding: createFinding(subject, presenceStatus, { projectFileChanged: isProjectFileChanged(contents) }),
            },
        };
    }

    if (coreHunks.length === 0) {
        return { outcome: { countedStatus: OVERRIDE_STATUS.coreUnchanged } };
    }

    return { pending: { ...subject, contents, hunks: coreHunks } };
};
