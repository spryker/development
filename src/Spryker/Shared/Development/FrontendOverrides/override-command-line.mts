import { InvalidInputError } from './errors.mts';
import {
    INSTALLED_PACKAGES_PATH,
    NEW_DECISIONS_PATH,
    OVERRIDES_DATA_DIRECTORY,
    PORT_TASK_DIRECTORY,
    REVIEW_DECISIONS_PATH,
    SAVED_FILES_DIRECTORY,
    SAVE_STATE_HOOK,
} from './history/saved-state.mts';

const OUTPUT_FORMATS = ['text', 'json'] as const;

type OutputFormat = (typeof OUTPUT_FORMATS)[number];

export interface OverrideCommandLine {
    format: OutputFormat;
    isVerbose: boolean;
    isEveryDetailShown: boolean;
    isHelpRequested: boolean;
    fileFilters: string[];
}

export const OVERRIDES_COMMAND = 'vendor/bin/frontend-overrides';

export const PORT_TASK_FILE = `${PORT_TASK_DIRECTORY}/task.md`;

export const OVERRIDES_USAGE = `
Usage: ${OVERRIDES_COMMAND} [options] [file ...]

Reports which project overrides of storefront files sit on a core file that the last composer update changed, and
whether the core change reaches the override by itself. The command changes no project file except composer.json,
where it adds the composer hook below. It writes its own files only under ${OVERRIDES_DATA_DIRECTORY}; keep that
directory out of git, as the standard project .gitignore does. The exit code is 0 whatever it finds.

When a composer update starts, the hook saves composer.lock, ${INSTALLED_PACKAGES_PATH} and the Theme directories of
the core packages and of the project to ${SAVED_FILES_DIRECTORY}. After the update the command compares that state with the project as it is now; it
needs no git history and no network. The command adds these two scripts to "scripts" in the composer.json of the
project, or their commands to the lists that are there already, and says so in one line. When it cannot write
composer.json without changing more than the scripts, it says that, and you add them yourself:

  ${SAVE_STATE_HOOK}

Once the hook is in composer.json, the next composer update saves the state before it starts; run the command after
that update. The update that installs this command runs without the hook, so update spryker/development alone first. The saved state stays while you update with composer, so several updates in a row stay in one report. It is saved
again when composer.lock changes in another way, for example on a switch of the branch. When nothing is left to port,
the report marks the list as finished, and the next update saves a new state. Until then the report can run again.

A text run also writes a task for an AI assistant (Claude, Copilot, Cursor and others) to ${PORT_TASK_FILE}: the
rules of the port, and one folder per file to port with the core file before and after the update. To port with an
assistant, ask it: Do the task in ${PORT_TASK_FILE}

Without a file the report shows the summary and the TO DO list. With a file name or a part of a path it shows
the details of the matching overrides; in JSON it keeps only the matching entries.

Options:
  --format <text|json>    Output format (default: text)
  --all                   Show the details of every override that needs work
  -v, --verbose           Show every status, list and detail: the core diff of SCSS overrides, the files of
                          every grouped section, the unused decisions and the unmapped modules
  -h, --help              Show this help message

Decisions:
  A core change you ported in your own markup, had before, or left out on purpose stays in the TO DO list until
  you decide it. Write your decisions to ${NEW_DECISIONS_PATH}:

  [
      {
          "projectPath": "src/Pyz/Yves/...",
          "change": "<id of an item of openChanges>",
          "decision": "ported" | "already-there" | "left-out",
          "note": "<what you did, where the change already is, or why you left it out>"
      }
  ]

  Copy projectPath and the id from the entry of the file in the task or in the --format=json report. The next run of
  the command moves the decisions to ${REVIEW_DECISIONS_PATH} and shows the list without them.
  One decision closes one core change, and it holds until the project file changes. The composer hook removes the
  decisions when a new list starts.
`.trim();

const VALUE_OPTIONS = ['--format'] as const;

type ValueOption = (typeof VALUE_OPTIONS)[number];

const isValueOption = (name: string): name is ValueOption => (VALUE_OPTIONS as readonly string[]).includes(name);

const buildOptionError = (problem: string, action: string): InvalidInputError =>
    new InvalidInputError(`${problem} ${action} Run with --help to see the options.`);

const splitOption = (argument: string): [string, string | null] => {
    const separatorIndex = argument.indexOf('=');

    return argument.startsWith('--') && separatorIndex !== -1
        ? [argument.slice(0, separatorIndex), argument.slice(separatorIndex + 1)]
        : [argument, null];
};

const FLAG_OPTIONS = ['-v', '--verbose', '-h', '--help', '--all'];

interface ParsedArguments {
    values: Map<ValueOption, string>;
    flags: Set<string>;
    fileFilters: string[];
}

const readValues = (argumentList: string[]): ParsedArguments => {
    const values = new Map<ValueOption, string>();
    const flags = new Set<string>();
    const fileFilters: string[] = [];

    for (let index = 0; index < argumentList.length; index++) {
        const [name, inlineValue] = splitOption(argumentList[index]);

        if (FLAG_OPTIONS.includes(name) && inlineValue === null) {
            flags.add(name);
        } else if (!name.startsWith('-') && name.trim() !== '') {
            fileFilters.push(name.trim());
        } else if (isValueOption(name)) {
            const value = inlineValue ?? argumentList[++index];

            if (value === undefined) {
                throw buildOptionError(
                    `The option ${name} needs a value.`,
                    `Pass it as ${name} <value> or ${name}=<value>.`,
                );
            }

            values.set(name, value);
        } else {
            throw buildOptionError(
                `The argument "${argumentList[index]}" is not a known option.`,
                'Remove it or correct its spelling.',
            );
        }
    }

    return { values, flags, fileFilters };
};

const readFormat = (value: string | undefined): OutputFormat => {
    if (value === undefined) {
        return 'text';
    }

    const format = OUTPUT_FORMATS.find((candidate) => candidate === value);

    if (format === undefined) {
        throw buildOptionError(
            `The value "${value}" of --format is not a known output format.`,
            `Pass --format=${OUTPUT_FORMATS[0]} or --format=${OUTPUT_FORMATS[1]}.`,
        );
    }

    return format;
};

export const parseOverrideCommandLine = (argumentList: string[]): OverrideCommandLine => {
    const { values, flags, fileFilters } = readValues(argumentList);

    return {
        format: readFormat(values.get('--format')),
        isVerbose: flags.has('-v') || flags.has('--verbose'),
        isEveryDetailShown: flags.has('--all') || flags.has('-v') || flags.has('--verbose'),
        isHelpRequested: flags.has('-h') || flags.has('--help'),
        fileFilters,
    };
};
