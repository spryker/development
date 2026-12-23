import type { OverrideApplication } from '../applications/override-application.mts';
import { mapWithConcurrency } from '../history/concurrency.mts';
import { diffCoreContents } from '../analysis/core-differ.mts';
import {
    doesNeedCoreDiff,
    findStatusWithoutContents,
    finishChangedCore,
    prepareEntry,
    readCurrentProjectSource,
    readProjectSourceBefore,
    type ChangedCoreCase,
    type EntryContents,
    type EntryOutcome,
    type ExtendsStructures,
    type OverrideSubject,
    type PreparedEntry,
} from '../analysis/override-classifier.mts';
import type { OverrideFinding } from '../analysis/override-finding.mts';
import type { OverrideSpan } from '../scan/override-span-reader.mts';
import { createScssLocator, findBlockLines } from './project-locations.mts';
import {
    applyReviewDecisions,
    describeDecisionKey,
    hashProjectSource,
    type ReviewDecision,
} from '../analysis/review-decisions.mts';
import {
    COUNTED_ONLY_STATUSES,
    LISTED_STATUSES,
    OVERRIDE_FORMS,
    OVERRIDE_STATUS,
    type OverrideStatus,
} from '../analysis/override-status.mts';
import type { OverrideEntry, OverrideSide } from '../scan/override-types.mts';
import type { TwigStructureReader, TwigTemplateSource, TwigTemplateStructure } from '../twig/twig-structure.mts';
import { describeTypeScriptOverride } from '../typescript/typescript-override-form.mts';
import { haveSameTypeScriptSyntax } from '../typescript/typescript-source.mts';

const COMPARISON_CONCURRENCY = 8;

export interface OverrideReport {
    applicationId: string;
    from: string;
    changedPackageCount: number;
    overrideCount: number;
    findings: OverrideFinding[];
    counts: Record<OverrideStatus, number>;
    unmappedModules: string[];
    ambiguousModules: Record<string, string[]>;
    unusedReviewDecisions: ReviewDecision[];
}

interface Candidate {
    entry: OverrideEntry;
    projectSources: Record<OverrideSide, string | null>;
}

type ProjectStructures = Map<string, TwigTemplateStructure>;

const keyProjectSource = (projectPath: string, source: string): string => `${projectPath}\0${source}`;

const readCandidate = async (span: OverrideSpan, entry: OverrideEntry): Promise<Candidate> => {
    const [from, to] = await Promise.all([
        span.contentReader.readProjectFile(entry, 'from'),
        span.contentReader.readProjectFile(entry, 'to'),
    ]);

    return { entry, projectSources: { from, to } };
};

const selectCurrentSide = (projectSources: Record<OverrideSide, string | null>): OverrideSide =>
    projectSources.to === null ? 'from' : 'to';

const readContents = async (span: OverrideSpan, { entry, projectSources }: Candidate): Promise<EntryContents> => {
    const [coreFrom, coreTo] = await Promise.all([
        span.contentReader.readCoreFile(entry, 'from'),
        span.contentReader.readCoreFile(entry, 'to'),
    ]);

    return {
        projectFrom: projectSources.from,
        projectTo: projectSources.to,
        coreFrom,
        coreTo,
    };
};

const collectProjectTemplates = (candidates: Candidate[]): TwigTemplateSource[] => {
    const templates = new Map<string, TwigTemplateSource>();

    for (const { entry, projectSources } of candidates) {
        if (entry.kind !== 'twig') {
            continue;
        }

        for (const source of Object.values(projectSources)) {
            if (source !== null) {
                templates.set(keyProjectSource(entry.projectPath, source), { id: entry.projectPath, source });
            }
        }
    }

    return [...templates.values()];
};

const analyzeProjectTemplates = async (
    candidates: Candidate[],
    readTwigStructures: TwigStructureReader,
): Promise<ProjectStructures> => {
    const templates = collectProjectTemplates(candidates);
    const structures = await readTwigStructures(templates);

    return new Map(
        templates.map((template, index) => [keyProjectSource(template.id, template.source), structures[index]]),
    );
};

const describeUntokenisableProject = (error: string): string =>
    `${error} The override is treated as a full copy of the core template, because nothing more is known about it.`;

const EXTENDED_TEMPLATE_PATTERN = /^@?([A-Za-z][A-Za-z0-9_]*):([A-Za-z][A-Za-z0-9_]*)(?::[^/]+)?\/(.+)$/;

const isOverriddenCoreTemplate = (
    application: OverrideApplication,
    extendedTemplate: string,
    corePath: string,
): boolean => {
    const core = application.parseCoreFilePath(corePath);
    const extended = EXTENDED_TEMPLATE_PATTERN.exec(extendedTemplate);

    return (
        core !== null &&
        extended !== null &&
        core.coreNamespace === extended[1] &&
        core.moduleName === extended[2] &&
        core.relativePath === extended[3]
    );
};

const describeOtherCoreParent = (extendedTemplate: string, corePath: string): string =>
    `The project template extends "${extendedTemplate}", which is not the core template ${corePath} it overrides, ` +
    `so it is judged as a full copy of that core template.`;

const createTwigSubject = (
    application: OverrideApplication,
    candidate: Candidate,
    projectStructures: ProjectStructures,
    coreNamespaces: readonly string[],
): OverrideSubject => {
    const { entry, projectSources } = candidate;
    const source = projectSources[selectCurrentSide(projectSources)];
    const structure = source === null ? null : projectStructures.get(keyProjectSource(entry.projectPath, source))!;
    const extendedTemplate =
        structure !== null &&
        structure.error === null &&
        structure.extendsNamespace !== null &&
        coreNamespaces.includes(structure.extendsNamespace)
            ? (structure.extendsTemplate ?? '')
            : null;
    const isExtendingOverriddenTemplate =
        extendedTemplate !== null && isOverriddenCoreTemplate(application, extendedTemplate, entry.corePath);

    return {
        entry,
        kind: isExtendingOverriddenTemplate ? OVERRIDE_FORMS.extends : OVERRIDE_FORMS.fullCopy,
        warnings: [
            ...(structure?.error == null ? [] : [describeUntokenisableProject(structure.error)]),
            ...(extendedTemplate === null || isExtendingOverriddenTemplate
                ? []
                : [describeOtherCoreParent(extendedTemplate, entry.corePath)]),
        ],
        typeScript: null,
    };
};

const createTypeScriptSubject = (application: OverrideApplication, candidate: Candidate): OverrideSubject => {
    const { entry, projectSources } = candidate;
    const typeScript = describeTypeScriptOverride(
        application,
        entry,
        projectSources[selectCurrentSide(projectSources)]!,
    );

    return { entry, kind: typeScript.form, warnings: [], typeScript };
};

const createSubject = (
    application: OverrideApplication,
    candidate: Candidate,
    projectStructures: ProjectStructures,
    coreNamespaces: readonly string[],
): OverrideSubject => {
    if (candidate.entry.kind === 'twig') {
        return createTwigSubject(application, candidate, projectStructures, coreNamespaces);
    }

    return candidate.entry.kind === 'ts'
        ? createTypeScriptSubject(application, candidate)
        : { entry: candidate.entry, kind: OVERRIDE_FORMS.scss, warnings: [], typeScript: null };
};

const prepareCandidate = async (
    candidate: Candidate,
    contents: EntryContents,
    subject: OverrideSubject,
): Promise<PreparedEntry> => {
    const oldCore = contents.coreFrom ?? '';
    const newCore = contents.coreTo ?? '';
    const coreHunks =
        doesNeedCoreDiff(contents) && !(candidate.entry.kind === 'ts' && haveSameTypeScriptSyntax(oldCore, newCore))
            ? await diffCoreContents(candidate.entry.corePath, oldCore, newCore)
            : [];

    return prepareEntry(subject, contents, coreHunks);
};

const describeCoreTemplateId = (changedCase: ChangedCoreCase, version: 'old' | 'new'): string =>
    `${changedCase.entry.corePath} (${version})`;

const collectCoreTemplates = (changedCases: ChangedCoreCase[]): TwigTemplateSource[] =>
    changedCases
        .filter((changedCase) => changedCase.kind === OVERRIDE_FORMS.extends)
        .flatMap((changedCase) => [
            { id: describeCoreTemplateId(changedCase, 'old'), source: changedCase.contents.coreFrom ?? '' },
            { id: describeCoreTemplateId(changedCase, 'new'), source: changedCase.contents.coreTo ?? '' },
        ]);

const finishCase = (
    changedCase: ChangedCoreCase,
    projectStructures: ProjectStructures,
    coreStructures: ReadonlyMap<string, TwigTemplateStructure>,
): Promise<OverrideFinding> => {
    const sourceBefore = readProjectSourceBefore(changedCase.contents);
    const extendsStructures: ExtendsStructures | null =
        changedCase.kind === OVERRIDE_FORMS.extends
            ? {
                  project: projectStructures.get(
                      keyProjectSource(changedCase.entry.projectPath, readCurrentProjectSource(changedCase.contents)),
                  )!,
                  projectBefore:
                      sourceBefore === null
                          ? null
                          : projectStructures.get(keyProjectSource(changedCase.entry.projectPath, sourceBefore))!,
                  oldCore: coreStructures.get(describeCoreTemplateId(changedCase, 'old'))!,
                  newCore: coreStructures.get(describeCoreTemplateId(changedCase, 'new'))!,
              }
            : null;

    return finishChangedCore(changedCase, extendsStructures);
};

const addProjectLocations = (
    finding: OverrideFinding,
    changedCase: ChangedCoreCase,
    projectStructures: ProjectStructures,
): OverrideFinding => {
    const projectSource = readCurrentProjectSource(changedCase.contents);

    if (finding.kind === OVERRIDE_FORMS.extends) {
        return {
            ...finding,
            blockLines: findBlockLines(projectStructures.get(keyProjectSource(finding.projectPath, projectSource))),
        };
    }

    if (finding.scss === null) {
        return finding;
    }

    const locate = createScssLocator(projectSource);

    return {
        ...finding,
        scss: {
            ...finding.scss,
            declarationChanges: finding.scss.declarationChanges.map((change) => ({
                ...change,
                projectLine: locate(change),
            })),
        },
    };
};

const buildCounts = (outcomes: EntryOutcome[]): Record<OverrideStatus, number> => {
    const counts = Object.fromEntries(
        [...LISTED_STATUSES, ...COUNTED_ONLY_STATUSES].map((status) => [status, 0]),
    ) as Record<OverrideStatus, number>;

    for (const outcome of outcomes) {
        counts['finding' in outcome ? outcome.finding.status : outcome.countedStatus]++;
    }

    return counts;
};

const compareFindings = (left: OverrideFinding, right: OverrideFinding): number => {
    const statusOrder = LISTED_STATUSES.indexOf(left.status) - LISTED_STATUSES.indexOf(right.status);

    if (statusOrder !== 0) {
        return statusOrder;
    }

    return left.projectPath < right.projectPath ? -1 : left.projectPath > right.projectPath ? 1 : 0;
};

export const buildOverrideReport = async (
    span: OverrideSpan,
    readTwigStructures: TwigStructureReader,
    reportProgress: (message: string) => void = () => undefined,
): Promise<OverrideReport> => {
    const countedStatuses = span.entries.map(findStatusWithoutContents);

    reportProgress(
        `comparing ${countedStatuses.filter((status) => status === null).length} overrides of the changed packages`,
    );

    const candidates = await Promise.all(
        span.entries
            .filter((_entry, index) => countedStatuses[index] === null)
            .map((entry) => readCandidate(span, entry)),
    );
    const projectStructures = await analyzeProjectTemplates(candidates, readTwigStructures);
    const contents = await Promise.all(candidates.map((candidate) => readContents(span, candidate)));
    const prepared = await mapWithConcurrency(candidates, COMPARISON_CONCURRENCY, (candidate, index) =>
        prepareCandidate(
            candidate,
            contents[index],
            createSubject(span.application, candidate, projectStructures, span.coreNamespaces),
        ),
    );
    const changedCases = prepared.flatMap((entry) => ('pending' in entry ? [entry.pending] : []));
    const coreStructures = new Map(
        (await readTwigStructures(collectCoreTemplates(changedCases))).map((structure) => [structure.id, structure]),
    );
    const usedDecisionKeys = new Set<string>();
    const finishedCases = await mapWithConcurrency(changedCases, COMPARISON_CONCURRENCY, async (changedCase) => {
        const projectFileHash = hashProjectSource(readCurrentProjectSource(changedCase.contents));
        const outcome = applyReviewDecisions(
            await finishCase(changedCase, projectStructures, coreStructures),
            span.reviewDecisions,
            projectFileHash,
        );
        const finding = [OVERRIDE_STATUS.needsPort, OVERRIDE_STATUS.reviewed].some(
            (status) => status === outcome.finding.status,
        )
            ? addProjectLocations(outcome.finding, changedCase, projectStructures)
            : outcome.finding;

        outcome.usedDecisions.forEach((decision) => usedDecisionKeys.add(describeDecisionKey(decision)));

        if (finding.status !== OVERRIDE_STATUS.needsPort && finding.status !== OVERRIDE_STATUS.reviewed) {
            return finding;
        }

        const describedFinding = { ...finding, projectFileHash };

        return finding.status === OVERRIDE_STATUS.reviewed
            ? describedFinding
            : {
                  ...describedFinding,
                  coreSource: {
                      before: changedCase.contents.coreFrom ?? '',
                      after: changedCase.contents.coreTo ?? '',
                  },
              };
    });
    const outcomesByPath = new Map<string, EntryOutcome>();

    span.entries.forEach((entry, index) => {
        const countedStatus = countedStatuses[index];

        if (countedStatus !== null) {
            outcomesByPath.set(entry.projectPath, { countedStatus });
        }
    });
    candidates.forEach((candidate, index) => {
        const entry = prepared[index];

        if ('outcome' in entry) {
            outcomesByPath.set(candidate.entry.projectPath, entry.outcome);
        }
    });
    changedCases.forEach((changedCase, index) => {
        outcomesByPath.set(changedCase.entry.projectPath, { finding: finishedCases[index] });
    });

    const outcomes = span.entries.map((entry) => outcomesByPath.get(entry.projectPath)!);
    const findings = outcomes.flatMap((outcome) => ('finding' in outcome ? [outcome.finding] : []));
    const unjudgedPaths = new Set(span.ambiguousProjectPaths);

    return {
        applicationId: span.application.id,
        from: span.from,
        changedPackageCount: span.changedPackages.length,
        overrideCount: span.entries.length,
        findings: findings.sort(compareFindings),
        counts: buildCounts(outcomes),
        unmappedModules: span.unmappedModules,
        ambiguousModules: span.ambiguousModules,
        unusedReviewDecisions:
            span.changedPackages.length === 0
                ? []
                : span.reviewDecisions.filter(
                      (decision) =>
                          !usedDecisionKeys.has(describeDecisionKey(decision)) &&
                          !unjudgedPaths.has(decision.projectPath),
                  ),
    };
};
