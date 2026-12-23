import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { InvalidInputError, OverrideReportError, describeError, readOptionalFile } from '../errors.mts';
import { LOCK_FILE_NAME } from './lock.mts';
import { VENDOR_DIRECTORY } from '../scan/override-configuration.mts';
import { SOURCE_DIRECTORY, THEME_DIRECTORY_NAME } from '../scan/override-types.mts';

export const OVERRIDES_DATA_DIRECTORY = 'data/frontend-overrides';
export const SAVED_LOCK_PATH = `${OVERRIDES_DATA_DIRECTORY}/${LOCK_FILE_NAME}`;
export const SAVED_FILES_DIRECTORY = `${OVERRIDES_DATA_DIRECTORY}/before`;
export const INSTALLED_PACKAGES_PATH = `${VENDOR_DIRECTORY}/composer/installed.json`;
const SAVED_FILES_COMPLETE_NAME = '.complete';
const SAVED_FILES_COMPLETE_PATH = `${SAVED_FILES_DIRECTORY}/${SAVED_FILES_COMPLETE_NAME}`;
const SAVED_FILES_DROPPED_NAME = '.dropped';
const SAVED_FILES_LIST_PATH = `${OVERRIDES_DATA_DIRECTORY}/before.list`;
const SAVED_FILES_ARCHIVE_NAME = 'before.tar';
const SAVED_FILES_ARCHIVE_PATH = `${OVERRIDES_DATA_DIRECTORY}/${SAVED_FILES_ARCHIVE_NAME}`;
const LOCK_AFTER_UPDATE_PATH = `${OVERRIDES_DATA_DIRECTORY}/${LOCK_FILE_NAME}.after`;
const LOCK_BEFORE_UNFINISHED_UPDATE_PATH = `${OVERRIDES_DATA_DIRECTORY}/${LOCK_FILE_NAME}.updating`;
export const REVIEW_DECISIONS_PATH = `${OVERRIDES_DATA_DIRECTORY}/reviewed.json`;
export const PORT_TASK_DIRECTORY = `${OVERRIDES_DATA_DIRECTORY}/task`;
export const NEW_DECISIONS_PATH = `${PORT_TASK_DIRECTORY}/decisions.json`;
const FINISHED_LIST_PATH = `${OVERRIDES_DATA_DIRECTORY}/finished`;
const FINISHED_LIST_NOTE =
    'The override report found nothing left to port. The next composer update starts a new list.\n';

export const SAVE_STATE_HOOK_MARKER = ': frontend-overrides hook;';

const SAVE_FAILURE_NOTE =
    `frontend-overrides: the state of the project before this composer update could not be saved to ` +
    `${SAVED_FILES_DIRECTORY} (see the error above), so the report cannot compare this update. Fix the cause; the ` +
    `next composer update saves the state again.`;
const HOOK_WRITE_FAILURE_NOTE =
    `frontend-overrides: the hook could not write to ${OVERRIDES_DATA_DIRECTORY} (see the error above), so the report ` +
    `may not see how this composer update ended. Make that directory writable.`;
const MISSING_INSTALLED_PACKAGES_NOTE = `frontend-overrides: ${INSTALLED_PACKAGES_PATH} is missing, so no core package is installed to save.`;
const UNEXPECTED_DIRECTORY_NAME_NOTE =
    `frontend-overrides: a directory name under ${VENDOR_DIRECTORY} or ${SOURCE_DIRECTORY} holds a line break, so the ` +
    `list of ${THEME_DIRECTORY_NAME} directories cannot be read safely.`;

const IS_SAVED_STATE_KEPT =
    `[ -f ${SAVED_LOCK_PATH} ] && [ -f ${SAVED_FILES_COMPLETE_PATH} ] && [ ! -f ${FINISHED_LIST_PATH} ] && ` +
    `{ [ ! -f ${LOCK_AFTER_UPDATE_PATH} ] || cmp -s ${LOCK_FILE_NAME} ${LOCK_AFTER_UPDATE_PATH} || ` +
    `{ [ -f ${LOCK_BEFORE_UNFINISHED_UPDATE_PATH} ] && cmp -s ${LOCK_BEFORE_UNFINISHED_UPDATE_PATH} ${LOCK_AFTER_UPDATE_PATH}; }; }`;
const LIST_THEME_DIRECTORY_CONTENT = `-exec printf '%s/.\\n' {} +`;
const SAVE_STATE =
    `(mkdir -p ${OVERRIDES_DATA_DIRECTORY} && rm -f ${SAVED_FILES_COMPLETE_PATH} && ` +
    `{ [ ! -d ${SAVED_FILES_DIRECTORY} ] || chmod -R u+w ${SAVED_FILES_DIRECTORY}; } && ` +
    `rm -rf ${SAVED_FILES_DIRECTORY} ${SAVED_FILES_LIST_PATH} ${SAVED_FILES_ARCHIVE_PATH} && ` +
    `rm -f ${FINISHED_LIST_PATH} ${REVIEW_DECISIONS_PATH} ${NEW_DECISIONS_PATH} ${LOCK_AFTER_UPDATE_PATH} ${LOCK_BEFORE_UNFINISHED_UPDATE_PATH} && ` +
    `cp ${LOCK_FILE_NAME} ${SAVED_LOCK_PATH} && ` +
    `{ if [ ! -f ${INSTALLED_PACKAGES_PATH} ]; then echo '${MISSING_INSTALLED_PACKAGES_NOTE}' >&2; exit 1; fi; } && ` +
    `echo ${INSTALLED_PACKAGES_PATH} > ${SAVED_FILES_LIST_PATH} && ` +
    `find -L ${VENDOR_DIRECTORY} -mindepth 7 -maxdepth 7 -type d -name ${THEME_DIRECTORY_NAME} ` +
    `-path '${VENDOR_DIRECTORY}/*/*/${SOURCE_DIRECTORY}/*/*/*/${THEME_DIRECTORY_NAME}' ${LIST_THEME_DIRECTORY_CONTENT} >> ${SAVED_FILES_LIST_PATH} && ` +
    `{ if [ -d ${SOURCE_DIRECTORY} ]; then find -L ${SOURCE_DIRECTORY} -mindepth 4 -maxdepth 4 -type d ` +
    `-name ${THEME_DIRECTORY_NAME} ${LIST_THEME_DIRECTORY_CONTENT} >> ${SAVED_FILES_LIST_PATH}; fi; } && ` +
    `{ if grep -v -e '^${VENDOR_DIRECTORY}/' -e '^${SOURCE_DIRECTORY}/' ${SAVED_FILES_LIST_PATH} > /dev/null; then ` +
    `echo '${UNEXPECTED_DIRECTORY_NAME_NOTE}' >&2; exit 1; fi; } && ` +
    `tar cf ${SAVED_FILES_ARCHIVE_PATH} -T ${SAVED_FILES_LIST_PATH} && mkdir ${SAVED_FILES_DIRECTORY} && ` +
    `(cd ${SAVED_FILES_DIRECTORY} && tar xf ../${SAVED_FILES_ARCHIVE_NAME}) && ` +
    `rm -f ${SAVED_FILES_LIST_PATH} ${SAVED_FILES_ARCHIVE_PATH} && touch ${SAVED_FILES_COMPLETE_PATH})`;

export const SAVE_STATE_HOOK_COMMANDS = {
    'pre-update-cmd':
        `${SAVE_STATE_HOOK_MARKER} [ ! -f ${LOCK_FILE_NAME} ] || { ` +
        `if ! { ${IS_SAVED_STATE_KEPT}; }; then ${SAVE_STATE} || echo '${SAVE_FAILURE_NOTE}' >&2; fi; ` +
        `[ ! -f ${SAVED_LOCK_PATH} ] || [ -f ${LOCK_BEFORE_UNFINISHED_UPDATE_PATH} ] || ` +
        `cp ${LOCK_FILE_NAME} ${LOCK_BEFORE_UNFINISHED_UPDATE_PATH} || echo '${HOOK_WRITE_FAILURE_NOTE}' >&2; }`,
    'post-update-cmd':
        `${SAVE_STATE_HOOK_MARKER} [ ! -f ${SAVED_LOCK_PATH} ] || { cp ${LOCK_FILE_NAME} ${LOCK_AFTER_UPDATE_PATH} && ` +
        `rm -f ${LOCK_BEFORE_UNFINISHED_UPDATE_PATH}; } || echo '${HOOK_WRITE_FAILURE_NOTE}' >&2`,
};

export type ComposerHookEvent = keyof typeof SAVE_STATE_HOOK_COMMANDS;

export const SAVE_STATE_HOOK = Object.entries(SAVE_STATE_HOOK_COMMANDS)
    .map(([event, command]) => `${JSON.stringify(event)}: ${JSON.stringify(command)}`)
    .join(', ');

export interface SavedState {
    filesDirectory: string;
}

export const findSavedState = async (projectRoot: string): Promise<SavedState> => {
    const lockPath = join(projectRoot, SAVED_LOCK_PATH);
    const currentLock = await readOptionalFile(join(projectRoot, LOCK_FILE_NAME));

    if ((await readOptionalFile(lockPath)) === null) {
        throw new InvalidInputError(
            `No state from before a composer update is saved in ${join(projectRoot, OVERRIDES_DATA_DIRECTORY)} yet, so ` +
                `there is nothing to compare: an update that ran before the composer hook was in composer.json cannot ` +
                `be compared, nor one during which the hook could not write ${OVERRIDES_DATA_DIRECTORY} (it printed the ` +
                `cause in the composer output). The hook saves the state when the next composer update starts; run the ` +
                `report after that update.`,
        );
    }

    if ((await readOptionalFile(join(projectRoot, SAVED_FILES_COMPLETE_PATH))) === null) {
        if ((await readOptionalFile(join(projectRoot, SAVED_FILES_DIRECTORY, SAVED_FILES_DROPPED_NAME))) !== null) {
            throw new InvalidInputError(
                `The report dropped the state saved in ${join(projectRoot, SAVED_FILES_DIRECTORY)}, because its ` +
                    `${INSTALLED_PACKAGES_PATH} could not be read. Run composer install; the next composer update saves ` +
                    `a new state, and the report compares that update.`,
            );
        }

        throw new InvalidInputError(
            `The files from before the last composer update were not saved completely in ` +
                `${join(projectRoot, SAVED_FILES_DIRECTORY)}; the hook printed the cause during that update, so the ` +
                `update cannot be compared. Fix the cause; the next composer update saves the state again, and the ` +
                `report compares that update.`,
        );
    }

    const lockBeforeUnfinishedUpdate = await readOptionalFile(join(projectRoot, LOCK_BEFORE_UNFINISHED_UPDATE_PATH));

    if (lockBeforeUnfinishedUpdate !== null && lockBeforeUnfinishedUpdate !== currentLock) {
        throw new InvalidInputError(
            `The last composer update in ${projectRoot} did not finish, or ${LOCK_FILE_NAME} changed after it started ` +
                `(for example by git pull): its post-update-cmd hook did not run, so ${LOCK_FILE_NAME} may not match ` +
                `the installed packages. Run composer update; when it finishes, run the report again.`,
        );
    }

    const lockAfterUpdate = await readOptionalFile(join(projectRoot, LOCK_AFTER_UPDATE_PATH));

    if (lockAfterUpdate !== null && lockAfterUpdate !== currentLock) {
        throw new InvalidInputError(
            `${LOCK_FILE_NAME} in ${projectRoot} changed after the last composer update without one, for example on a ` +
                `switch of the branch, so the state saved before that update does not belong to it. Run composer ` +
                `update; the hook then saves the state anew.`,
        );
    }

    return { filesDirectory: join(projectRoot, SAVED_FILES_DIRECTORY) };
};

export const discardSavedState = async ({ filesDirectory }: SavedState): Promise<void> => {
    const path = join(filesDirectory, SAVED_FILES_COMPLETE_NAME);

    try {
        await writeFile(join(filesDirectory, SAVED_FILES_DROPPED_NAME), '');
        await rm(path, { force: true });
    } catch (error) {
        throw new OverrideReportError(
            `${path} cannot be replaced by ${SAVED_FILES_DROPPED_NAME} (${describeError(error)}), so the next composer update would keep a saved state ` +
                `that cannot be read. Remove ${filesDirectory}, then run composer update.`,
        );
    }
};

export const recordListState = async (projectRoot: string, isListFinished: boolean): Promise<void> => {
    const path = join(projectRoot, FINISHED_LIST_PATH);

    try {
        await (isListFinished ? writeFile(path, FINISHED_LIST_NOTE) : rm(path, { force: true }));
    } catch (error) {
        throw new OverrideReportError(
            `${path} cannot be ${isListFinished ? 'written' : 'removed'} (${describeError(error)}), so the next composer update ` +
                `would not know whether to start a new list. Make ${join(projectRoot, OVERRIDES_DATA_DIRECTORY)} writable, ` +
                `then run the report again.`,
        );
    }
};
