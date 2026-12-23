import { join } from 'node:path';
import { OverrideReportError, describeError, readOptionalFile } from '../errors.mts';
import { replaceFile } from '../file-replacement.mts';
import {
    SAVE_STATE_HOOK,
    SAVE_STATE_HOOK_COMMANDS,
    SAVE_STATE_HOOK_MARKER,
    type ComposerHookEvent,
} from './saved-state.mts';

const COMPOSER_JSON_FILE_NAME = 'composer.json';

const COMPOSER_JSON_INDENTATION = 4;

type ScriptList = string | string[];

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value);

const isScriptList = (value: unknown): value is ScriptList =>
    typeof value === 'string' || (Array.isArray(value) && value.every((item) => typeof item === 'string'));

const stringifyComposerJson = (content: unknown): string =>
    `${JSON.stringify(content, null, COMPOSER_JSON_INDENTATION)}\n`;

const UNMARKED_EARLIER_HOOK_COMMANDS: readonly string[] = [
    '[ ! -f composer.lock ] || { [ -f data/frontend-overrides/composer.lock ] && { [ ! -f data/frontend-overrides/composer.lock.after ] || cmp -s composer.lock data/frontend-overrides/composer.lock.after; }; } || (mkdir -p data/frontend-overrides && cp composer.lock data/frontend-overrides/composer.lock)',
    '[ ! -f data/frontend-overrides/composer.lock ] || cp composer.lock data/frontend-overrides/composer.lock.after',
    '[ ! -f composer.lock ] || { [ -f data/frontend-overrides/composer.lock ] && [ ! -f data/frontend-overrides/finished ] && { [ ! -f data/frontend-overrides/composer.lock.after ] || cmp -s composer.lock data/frontend-overrides/composer.lock.after; }; } || (mkdir -p data/frontend-overrides && cp composer.lock data/frontend-overrides/composer.lock && rm -f data/frontend-overrides/finished data/frontend-overrides/composer.lock.after)',
    '[ ! -f composer.lock ] || { { [ -f data/frontend-overrides/composer.lock ] && [ ! -f data/frontend-overrides/finished ] && { [ ! -f data/frontend-overrides/composer.lock.after ] || cmp -s composer.lock data/frontend-overrides/composer.lock.after || { [ -f data/frontend-overrides/composer.lock.updating ] && cmp -s data/frontend-overrides/composer.lock.updating data/frontend-overrides/composer.lock.after; }; }; } || (mkdir -p data/frontend-overrides && cp composer.lock data/frontend-overrides/composer.lock && rm -f data/frontend-overrides/finished data/frontend-overrides/composer.lock.after data/frontend-overrides/composer.lock.updating); [ ! -f data/frontend-overrides/composer.lock ] || [ -f data/frontend-overrides/composer.lock.updating ] || cp composer.lock data/frontend-overrides/composer.lock.updating; }',
    '[ ! -f data/frontend-overrides/composer.lock ] || { cp composer.lock data/frontend-overrides/composer.lock.after && rm -f data/frontend-overrides/composer.lock.updating; }',
];

const isOwnHookCommand = (command: string): boolean =>
    command.startsWith(SAVE_STATE_HOOK_MARKER) || UNMARKED_EARLIER_HOOK_COMMANDS.includes(command);

const addCommand = (scriptList: ScriptList | undefined, command: string): ScriptList => {
    if (scriptList === undefined) {
        return command;
    }

    const commands = [scriptList].flat();

    if (commands.includes(command)) {
        return scriptList;
    }

    const otherCommands = commands.filter((item) => !isOwnHookCommand(item));

    return otherCommands.length === 0 ? command : [...otherCommands, command];
};

const describeManualInstallation = (composerJsonPath: string, reason: string): string =>
    `The composer hook that saves the state of the project before each update is missing in ${composerJsonPath}, ` +
    `and the report did not write it: ${reason}. Add these two scripts to "scripts" in that file, or add their commands to the ` +
    `lists that are there already: ${SAVE_STATE_HOOK}`;

const readComposerJson = async (composerJsonPath: string): Promise<string | null> => {
    try {
        return await readOptionalFile(composerJsonPath);
    } catch (error) {
        throw new OverrideReportError(
            `${composerJsonPath} cannot be read (${describeError(error)}), so the ` +
                `report cannot check the composer hook that saves the state of the project. Make the file readable, then run the ` +
                `report again.`,
        );
    }
};

const parseComposerJson = (text: string): { content: unknown; problem: string | null } => {
    try {
        return { content: JSON.parse(text), problem: null };
    } catch (error) {
        return {
            content: null,
            problem: `the file is not valid JSON (${describeError(error)})`,
        };
    }
};

export const installSaveStateHook = async (projectRoot: string): Promise<string> => {
    const composerJsonPath = join(projectRoot, COMPOSER_JSON_FILE_NAME);
    const text = await readComposerJson(composerJsonPath);

    if (text === null) {
        return '';
    }

    const { content, problem } = parseComposerJson(text);

    if (!isRecord(content)) {
        return describeManualInstallation(composerJsonPath, problem ?? 'the file is not a JSON object');
    }

    const scripts = content.scripts ?? {};

    if (!isRecord(scripts)) {
        return describeManualInstallation(composerJsonPath, 'its "scripts" is not an object');
    }

    const events = Object.keys(SAVE_STATE_HOOK_COMMANDS) as ComposerHookEvent[];
    const unreadableEvent = events.find((event) => scripts[event] !== undefined && !isScriptList(scripts[event]));

    if (unreadableEvent !== undefined) {
        return describeManualInstallation(
            composerJsonPath,
            `its "${unreadableEvent}" is neither a command nor a list of commands`,
        );
    }

    const currentScripts = scripts as Partial<Record<ComposerHookEvent, ScriptList>>;
    const updatedScripts = Object.fromEntries(
        events.map((event) => [event, addCommand(currentScripts[event], SAVE_STATE_HOOK_COMMANDS[event])]),
    );

    if (events.every((event) => JSON.stringify(updatedScripts[event]) === JSON.stringify(currentScripts[event]))) {
        return '';
    }

    if (stringifyComposerJson(content) !== text) {
        return describeManualInstallation(
            composerJsonPath,
            'writing it back in the composer format would change more than the scripts',
        );
    }

    try {
        await replaceFile(
            composerJsonPath,
            stringifyComposerJson({ ...content, scripts: { ...scripts, ...updatedScripts } }),
        );
    } catch (error) {
        return describeManualInstallation(composerJsonPath, `the file cannot be written (${describeError(error)})`);
    }

    return (
        `Added a composer hook to ${COMPOSER_JSON_FILE_NAME} (pre-update-cmd and post-update-cmd): when an ` +
        `update starts it saves composer.lock and the Theme directories that the report compares. Commit the change, then ` +
        `update with composer and run the report.`
    );
};
