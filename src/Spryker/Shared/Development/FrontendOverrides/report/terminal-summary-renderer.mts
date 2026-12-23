import {
    LISTED_STATUSES,
    OVERRIDE_STATUS,
    type ListedStatus,
    type OverrideStatus,
} from '../analysis/override-status.mts';
import { REVIEW_DECISIONS_PATH } from '../history/saved-state.mts';
import { pluralize } from './finding-text.mts';
import type { OverrideReport } from './override-report-builder.mts';
import type { Palette, Tone } from './terminal-palette.mts';

const CURRENT_STATE_LABEL = 'now';
const STATUS_COLUMN_WIDTH = 20;
const SUMMARY_COLUMN_WIDTH = 14;
const COUNT_COLUMN_WIDTH = 4;

const STATUS_DESCRIPTIONS: Record<ListedStatus, string> = {
    [OVERRIDE_STATUS.needsPort]: 'need a developer: the core change does not reach the project file',
    [OVERRIDE_STATUS.alreadyPorted]: 'the project file already holds the core change: nothing left to port',
    [OVERRIDE_STATUS.reviewed]: `every core change is decided in ${REVIEW_DECISIONS_PATH}: ported in your own way, already there or left out`,
    [OVERRIDE_STATUS.notApplicable]:
        'the core change replaces or removes code the project file does not have: nothing to port',
    [OVERRIDE_STATUS.syntaxOnly]: 'SCSS files whose core file changed in syntax only: nothing to port',
    [OVERRIDE_STATUS.arrives]: 'receive the core change by themselves: nothing to port',
    [OVERRIDE_STATUS.baseHookAdded]:
        'SCSS files whose core file gained a base hook, an extension point: nothing to port',
    [OVERRIDE_STATUS.coreFileRemoved]: 'the core file no longer exists: check where it moved',
    [OVERRIDE_STATUS.overrideRemoved]: 'the project removed the override after the update: the core file now applies',
};

const STATUS_TONES: Record<ListedStatus, Tone> = {
    [OVERRIDE_STATUS.needsPort]: 'attention',
    [OVERRIDE_STATUS.alreadyPorted]: 'success',
    [OVERRIDE_STATUS.reviewed]: 'success',
    [OVERRIDE_STATUS.notApplicable]: 'success',
    [OVERRIDE_STATUS.syntaxOnly]: 'success',
    [OVERRIDE_STATUS.arrives]: 'success',
    [OVERRIDE_STATUS.baseHookAdded]: 'success',
    [OVERRIDE_STATUS.coreFileRemoved]: 'warning',
    [OVERRIDE_STATUS.overrideRemoved]: 'success',
};

const NOTHING_TO_DO_PARTS: ReadonlyArray<[OverrideStatus, string]> = [
    [OVERRIDE_STATUS.alreadyPorted, 'already ported'],
    [OVERRIDE_STATUS.notApplicable, 'not applicable'],
    [OVERRIDE_STATUS.syntaxOnly, 'syntax only'],
    [OVERRIDE_STATUS.arrives, 'arrive by themselves'],
    [OVERRIDE_STATUS.baseHookAdded, 'base hook added'],
    [OVERRIDE_STATUS.overrideRemoved, 'override removed'],
    [OVERRIDE_STATUS.coreUnchanged, 'core unchanged'],
];

const CHECK_PARTS: ReadonlyArray<[OverrideStatus, string]> = [[OVERRIDE_STATUS.coreFileRemoved, 'core file removed']];

interface SummaryRenderOptions {
    palette: Palette;
    isVerbose: boolean;
    isFiltered: boolean;
    isListFinished: boolean;
}

export const renderSummary = (
    report: OverrideReport,
    { palette, isVerbose, isFiltered, isListFinished }: SummaryRenderOptions,
): string[] => {
    const renderCountRow = (
        label: string,
        width: number,
        count: number,
        description: string,
        tone: Tone | null,
        zeroTone: 'muted' | Tone = 'muted',
    ): string => {
        const countText = String(count).padStart(COUNT_COLUMN_WIDTH);

        if (count === 0) {
            return palette[zeroTone](`  ${label.padEnd(width)} ${countText}  ${description}`);
        }

        return `  ${label.padEnd(width)} ${tone === null ? countText : palette[tone](countText)}  ${description}`;
    };

    const renderStatusRow = (status: ListedStatus): string =>
        renderCountRow(
            status,
            STATUS_COLUMN_WIDTH,
            report.counts[status],
            STATUS_DESCRIPTIONS[status],
            STATUS_TONES[status],
        );

    const sumCounts = (parts: ReadonlyArray<[OverrideStatus, string]>): number =>
        parts.reduce((sum, [status]) => sum + report.counts[status], 0);

    const describeParts = (parts: ReadonlyArray<[OverrideStatus, string]>): string =>
        parts
            .filter(([status]) => report.counts[status] > 0)
            .map(([status, label]) => `${label} ${report.counts[status]}`)
            .join(', ');

    const renderShortSummary = (): string[] => {
        const toDoCount = report.counts[OVERRIDE_STATUS.needsPort];
        const decidedCount = report.counts[OVERRIDE_STATUS.reviewed];
        const checkCount = sumCounts(CHECK_PARTS);
        const addedCount = report.counts[OVERRIDE_STATUS.overrideAdded];
        const unmappedCount = report.unmappedModules.length;
        const isNothingCompared = report.overrideCount === 0;

        return [
            renderCountRow(
                'To do',
                SUMMARY_COLUMN_WIDTH,
                toDoCount,
                isNothingCompared
                    ? 'no project file was compared, so this report says nothing about your overrides'
                    : toDoCount === 0
                      ? 'every core change of the compared files is in them, decided or arrives by itself'
                      : `${pluralize(toDoCount, 'file needs', 'files need')} a core change: see TO DO`,
                'attention',
                isNothingCompared ? 'warning' : 'success',
            ),
            renderCountRow(
                'Decided',
                SUMMARY_COLUMN_WIDTH,
                decidedCount,
                `${pluralize(decidedCount, 'file has', 'files have')} every core change decided in ${REVIEW_DECISIONS_PATH}`,
                'success',
            ),
            renderCountRow(
                'Nothing to do',
                SUMMARY_COLUMN_WIDTH,
                sumCounts(NOTHING_TO_DO_PARTS),
                describeParts(NOTHING_TO_DO_PARTS),
                null,
            ),
            ...(checkCount === 0
                ? []
                : [
                      renderCountRow(
                          'Check',
                          SUMMARY_COLUMN_WIDTH,
                          checkCount,
                          `${describeParts(CHECK_PARTS)}: see below`,
                          'warning',
                      ),
                  ]),
            ...(addedCount === 0
                ? []
                : [
                      renderCountRow(
                          'New files',
                          SUMMARY_COLUMN_WIDTH,
                          addedCount,
                          `${pluralize(addedCount, 'project file or its core file', 'project files or their core files')} did not exist before the update, so there is nothing to compare`,
                          null,
                      ),
                  ]),
            ...(unmappedCount === 0
                ? []
                : [
                      renderCountRow(
                          'Not checked',
                          SUMMARY_COLUMN_WIDTH,
                          unmappedCount,
                          `project ${pluralize(unmappedCount, 'module matches', 'modules match')} no installed core package (run with -v for the names)`,
                          isNothingCompared ? 'warning' : null,
                      ),
                  ]),
        ];
    };

    return [
        `${palette.heading('Overrides report')}  ${report.from} -> ${CURRENT_STATE_LABEL}`,
        `${report.changedPackageCount} ${pluralize(report.changedPackageCount, 'package', 'packages')} changed in vendor/composer/installed.json; ` +
            `${report.overrideCount} project ${pluralize(report.overrideCount, 'override', 'overrides')} of core files compared.`,
        ...(isListFinished
            ? [palette.muted('Nothing is left to port: the next composer update starts a new list.')]
            : []),
        '',
        ...(report.changedPackageCount === 0
            ? [
                  palette.warning(
                      `Nothing to compare: vendor/composer/installed.json is the same in ${report.from} and in the project now.`,
                  ),
                  `Update the packages with composer first, then run the report.`,
              ]
            : isFiltered
              ? []
              : isVerbose
                ? [
                      ...LISTED_STATUSES.map(renderStatusRow),
                      renderCountRow(
                          'unchanged',
                          STATUS_COLUMN_WIDTH,
                          report.counts[OVERRIDE_STATUS.coreUnchanged],
                          `core file did not change (not listed); ${report.counts[OVERRIDE_STATUS.overrideAdded]} project files or their core files did not exist before the update (not listed)`,
                          null,
                      ),
                  ]
                : renderShortSummary()),
    ];
};
