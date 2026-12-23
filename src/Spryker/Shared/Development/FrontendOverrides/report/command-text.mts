import { OVERRIDES_COMMAND } from '../override-command-line.mts';

const PLAIN_ARGUMENT_PATTERN = /^[\w./:@%+-][\w./:@%+~-]*$/;

export const quoteArgument = (argument: string): string =>
    PLAIN_ARGUMENT_PATTERN.test(argument) ? argument : `'${argument.replaceAll("'", "'\\''")}'`;

export const describeCommand = (...argumentList: string[]): string =>
    [OVERRIDES_COMMAND, ...argumentList.map(quoteArgument)].join(' ');
