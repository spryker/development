import { TwigStructureUnavailableError } from '../errors.mts';
import { runProcess } from '../process-runner.mts';
import {
    TWIG_STRUCTURE_SCHEMA_VERSION,
    type TwigAssignmentStructure,
    type TwigBlockStructure,
    type TwigStructureReader,
    type TwigTemplateSource,
    type TwigTemplateStructure,
} from './twig-structure.mts';

const BATCH_BYTE_LIMIT = 4 * 1024 * 1024;
const PHP_EXECUTABLE = 'php';
const CONSOLE_PATH = 'vendor/bin/console';
const TWIG_STRUCTURE_COMMAND_NAME = 'dev:frontend-overrides:twig-structure';
const TWIG_STRUCTURE_CONSOLE = `${CONSOLE_PATH} ${TWIG_STRUCTURE_COMMAND_NAME}`;
const TWIG_STRUCTURE_COMMAND_NAMESPACE = TWIG_STRUCTURE_COMMAND_NAME.slice(
    0,
    TWIG_STRUCTURE_COMMAND_NAME.lastIndexOf(':'),
);
const UNREGISTERED_COMMAND_TEXTS = [
    `"${TWIG_STRUCTURE_COMMAND_NAME}" is not defined`,
    `There are no commands defined in the "${TWIG_STRUCTURE_COMMAND_NAMESPACE}" namespace`,
];
const COMMAND_FAILURE_PREFIX = `${TWIG_STRUCTURE_COMMAND_NAME} failed.`;
const TIMEOUT_MILLISECONDS = 300_000;
const ERROR_LINE_LENGTH = 160;
const PROBE_TEMPLATE: TwigTemplateSource = { id: 'availability-probe', source: '{% block probe %}{% endblock %}' };

const MANUAL_RUN_ADVICE = `Run "${PHP_EXECUTABLE} ${TWIG_STRUCTURE_CONSOLE}" by hand in the project root with {"schemaVersion":${TWIG_STRUCTURE_SCHEMA_VERSION},"templates":[]} on the standard input to see its output.`;

const buildUnavailableError = (problem: string, advice: string): TwigStructureUnavailableError =>
    new TwigStructureUnavailableError(
        `${problem} The overrides report cannot judge Twig overrides without the block structure that the console ` +
            `command ${TWIG_STRUCTURE_COMMAND_NAME} returns, so no report is produced. ${advice}`,
    );

const splitIntoBatches = (templates: TwigTemplateSource[]): TwigTemplateSource[][] => {
    const batches: TwigTemplateSource[][] = [];
    let currentBatch: TwigTemplateSource[] = [];
    let currentBytes = 0;

    for (const template of templates) {
        const templateBytes = Buffer.byteLength(template.source);

        if (currentBatch.length > 0 && currentBytes + templateBytes > BATCH_BYTE_LIMIT) {
            batches.push(currentBatch);
            currentBatch = [];
            currentBytes = 0;
        }

        currentBatch.push(template);
        currentBytes += templateBytes;
    }

    if (currentBatch.length > 0) {
        batches.push(currentBatch);
    }

    return batches;
};

const isStringOrNull = (value: unknown): value is string | null => value === null || typeof value === 'string';

const isBlockStructure = (value: unknown): value is TwigBlockStructure => {
    const block = value as Partial<Record<keyof TwigBlockStructure, unknown>> | null;

    return (
        typeof block === 'object' &&
        block !== null &&
        typeof block.name === 'string' &&
        typeof block.firstLine === 'number' &&
        typeof block.lastLine === 'number' &&
        isStringOrNull(block.parentBlock) &&
        typeof block.scope === 'string' &&
        typeof block.embedded === 'boolean' &&
        typeof block.declaredConditionally === 'boolean' &&
        typeof block.callsParent === 'boolean' &&
        typeof block.callsParentConditionally === 'boolean' &&
        Array.isArray(block.callsBlockFunction) &&
        block.callsBlockFunction.every(isStringOrNull) &&
        Array.isArray(block.readsVariables) &&
        block.readsVariables.every((name) => typeof name === 'string')
    );
};

const isAssignmentStructure = (value: unknown): value is TwigAssignmentStructure => {
    const assignment = value as Partial<Record<keyof TwigAssignmentStructure, unknown>> | null;

    return (
        typeof assignment === 'object' &&
        assignment !== null &&
        typeof assignment.variable === 'string' &&
        typeof assignment.firstLine === 'number' &&
        typeof assignment.lastLine === 'number' &&
        isStringOrNull(assignment.parentBlock) &&
        typeof assignment.readsItself === 'boolean'
    );
};

const isTemplateStructure = (value: unknown): value is TwigTemplateStructure => {
    const structure = value as Partial<Record<keyof TwigTemplateStructure, unknown>> | null;

    return (
        typeof structure === 'object' &&
        structure !== null &&
        typeof structure.id === 'string' &&
        isStringOrNull(structure.extendsTemplate) &&
        isStringOrNull(structure.extendsNamespace) &&
        isStringOrNull(structure.error) &&
        Array.isArray(structure.blocks) &&
        structure.blocks.every(isBlockStructure) &&
        Array.isArray(structure.assignments) &&
        structure.assignments.every(isAssignmentStructure)
    );
};

const findUnusableReason = (parsed: unknown, lastLine: string, batch: TwigTemplateSource[]): string | null => {
    const response = parsed as { schemaVersion?: unknown; templates?: unknown } | null;

    if (typeof response !== 'object' || response === null) {
        return `the last line of the output is not a JSON object: "${lastLine.slice(0, ERROR_LINE_LENGTH)}"`;
    }

    if (response.schemaVersion !== TWIG_STRUCTURE_SCHEMA_VERSION) {
        return `its schemaVersion is ${JSON.stringify(response.schemaVersion)}, and this report reads version ${TWIG_STRUCTURE_SCHEMA_VERSION}`;
    }

    if (!Array.isArray(response.templates) || response.templates.length !== batch.length) {
        return `it describes ${Array.isArray(response.templates) ? response.templates.length : 'no'} templates, and ${batch.length} were sent`;
    }

    const mismatchedIndex = response.templates.findIndex(
        (template, index) => !isTemplateStructure(template) || template.id !== batch[index].id,
    );

    return mismatchedIndex === -1
        ? null
        : `the template at position ${mismatchedIndex} is malformed or does not repeat the id "${batch[mismatchedIndex].id}" that was sent`;
};

const parseResponse = (output: string, batch: TwigTemplateSource[]): TwigTemplateStructure[] => {
    const lastLine =
        output
            .split('\n')
            .map((line) => line.trim())
            .filter((line) => line !== '')
            .pop() ?? '';
    let parsed: unknown = null;

    try {
        parsed = JSON.parse(lastLine);
    } catch {
        parsed = null;
    }

    const reason = findUnusableReason(parsed, lastLine, batch);

    if (reason !== null) {
        throw buildUnavailableError(
            `The console command ${TWIG_STRUCTURE_COMMAND_NAME} returned output the report cannot read: ${reason}.`,
            `${MANUAL_RUN_ADVICE} Update the Development module if the schema version differs.`,
        );
    }

    return (parsed as { templates: TwigTemplateStructure[] }).templates;
};

const readBatch = async (projectRoot: string, batch: TwigTemplateSource[]): Promise<TwigTemplateStructure[]> => {
    const finished = await runProcess({
        executable: PHP_EXECUTABLE,
        argumentList: [CONSOLE_PATH, TWIG_STRUCTURE_COMMAND_NAME],
        workingDirectory: projectRoot,
        timeoutMilliseconds: TIMEOUT_MILLISECONDS,
        input: JSON.stringify({ schemaVersion: TWIG_STRUCTURE_SCHEMA_VERSION, templates: batch }),
    });
    const output = finished.output.toString('utf8');

    if (finished.startFailure !== null) {
        throw buildUnavailableError(
            `PHP cannot be started: ${finished.startFailure}.`,
            `Run the report where PHP is installed, for example in the cli container of the docker SDK.`,
        );
    }

    if (finished.isTimedOut) {
        throw buildUnavailableError(
            `The console command ${TWIG_STRUCTURE_COMMAND_NAME} did not finish within ${TIMEOUT_MILLISECONDS / 1000} seconds.`,
            MANUAL_RUN_ADVICE,
        );
    }

    if (
        finished.exitCode !== 0 &&
        UNREGISTERED_COMMAND_TEXTS.some((text) => `${finished.errorOutput}\n${output}`.includes(text))
    ) {
        throw buildUnavailableError(
            `The project does not register the console command ${TWIG_STRUCTURE_COMMAND_NAME}.`,
            `Add new \\Spryker\\Zed\\Development\\Communication\\Console\\TwigStructureConsole() to the development ` +
                `commands of getConsoleCommands() in src/Pyz/Zed/Console/ConsoleDependencyProvider.php, then run the report again.`,
        );
    }

    const outputLines = `${finished.errorOutput}\n${output}`
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line !== '');
    const commandFailureLine = outputLines.find((line) => line.startsWith(COMMAND_FAILURE_PREFIX));

    if (finished.exitCode !== 0 && commandFailureLine !== undefined) {
        throw buildUnavailableError(
            `The console command ${TWIG_STRUCTURE_COMMAND_NAME} refused the request: ` +
                `${commandFailureLine.slice(COMMAND_FAILURE_PREFIX.length).trim()}`,
            MANUAL_RUN_ADVICE,
        );
    }

    if (finished.exitCode !== 0) {
        const outcome =
            finished.signal === null
                ? `failed with exit code ${finished.exitCode}`
                : `was terminated by the signal ${finished.signal}`;
        const firstOutputLine = (outputLines[0] ?? '').slice(0, ERROR_LINE_LENGTH).replace(/\.+$/, '');

        throw buildUnavailableError(
            `PHP ${outcome} while reading the Twig block structure. ` +
                `First line of its output: "${firstOutputLine}".`,
            MANUAL_RUN_ADVICE,
        );
    }

    return parseResponse(output, batch);
};

export const createTwigStructureReader =
    (projectRoot: string): TwigStructureReader =>
    async (templates) => {
        const structures: TwigTemplateStructure[] = [];

        for (const batch of splitIntoBatches(templates)) {
            structures.push(...(await readBatch(projectRoot, batch)));
        }

        return structures;
    };

export const assertTwigStructureAvailable = async (projectRoot: string): Promise<void> => {
    await readBatch(projectRoot, [PROBE_TEMPLATE]);
};
