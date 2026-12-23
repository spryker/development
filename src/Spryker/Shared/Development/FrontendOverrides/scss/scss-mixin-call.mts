const OPENING_BRACKETS = '([{';
const CLOSING_BRACKETS = ')]}';
const QUOTES = '\'"';
const ESCAPE = '\\';
const ARGUMENT_SEPARATOR = ',';
const REST_MARK = '...';
const COMPONENT_SELECTOR_PATTERN = /^(?:\$name\s*:\s*)?(['"])([^'"]+)\1$/;
const NAMED_ARGUMENT_PATTERN = /^\$([\w-]+)\s*:/;
const PARAMETER_NAME_PATTERN = /^\$([\w-]+)/;
const CONTENT_PARAMETERS_PATTERN = /^[^(]*\busing\s*\(/;

interface MixinParameter {
    name: string;
    isRequired: boolean;
}

interface MixinSignature {
    parameters: MixinParameter[];
    isOpenEnded: boolean;
}

interface MixinCall {
    positionalCount: number;
    argumentNames: string[];
    isSpread: boolean;
}

const unifyName = (name: string): string => name.replaceAll('_', '-');

const splitArguments = (text: string): string[] => {
    const start = CONTENT_PARAMETERS_PATTERN.test(text) ? -1 : text.indexOf('(');
    const parts = [''];
    let depth = 0;
    let quote: string | null = null;

    for (let index = start; index !== -1 && index < text.length; index++) {
        const character = text[index];
        const isEscaped = text[index - 1] === ESCAPE;

        if (quote !== null) {
            quote = character === quote && !isEscaped ? null : quote;
        } else if (QUOTES.includes(character)) {
            quote = character;
        } else if (OPENING_BRACKETS.includes(character) && ++depth === 1) {
            continue;
        } else if (CLOSING_BRACKETS.includes(character) && --depth === 0) {
            break;
        } else if (character === ARGUMENT_SEPARATOR && depth === 1) {
            parts.push('');

            continue;
        }

        parts[parts.length - 1] += character;
    }

    return parts.map((part) => part.trim()).filter((part) => part !== '');
};

const readSignature = (argumentsText: string): MixinSignature => {
    const parts = splitArguments(argumentsText);

    return {
        parameters: parts
            .filter((part) => !part.endsWith(REST_MARK))
            .map((part) => ({
                name: unifyName(PARAMETER_NAME_PATTERN.exec(part)?.[1] ?? part),
                isRequired: !NAMED_ARGUMENT_PATTERN.test(part),
            })),
        isOpenEnded: parts.some((part) => part.endsWith(REST_MARK)),
    };
};

const readCall = (argumentsText: string): MixinCall => {
    const parts = splitArguments(argumentsText);
    const argumentNames = parts.flatMap((part) => {
        const name = NAMED_ARGUMENT_PATTERN.exec(part)?.[1];

        return name === undefined ? [] : [unifyName(name)];
    });

    return {
        positionalCount: parts.length - argumentNames.length,
        argumentNames,
        isSpread: parts.some((part) => part.endsWith(REST_MARK)),
    };
};

export const readArgumentNames = (argumentsText: string): string[] => readCall(argumentsText).argumentNames;

export const readComponentSelector = (argumentsText: string): string | null =>
    splitArguments(argumentsText)
        .map((part) => COMPONENT_SELECTOR_PATTERN.exec(part)?.[2] ?? null)
        .find((selector) => selector !== null) ?? null;

export const findRejectedArguments = (signatureText: string, callText: string): string | null => {
    const { parameters, isOpenEnded } = readSignature(signatureText);
    const { positionalCount, argumentNames, isSpread } = readCall(callText);

    if (isSpread) {
        return null;
    }

    const repeatedParameter = parameters.slice(0, positionalCount).find(({ name }) => argumentNames.includes(name));

    if (repeatedParameter !== undefined) {
        return `its argument $${repeatedParameter.name} is passed both by position and by name`;
    }

    const unknownName = argumentNames.find((name) => parameters.every((parameter) => parameter.name !== name));

    if (unknownName !== undefined && !isOpenEnded) {
        return `it no longer has the argument $${unknownName}`;
    }

    if (positionalCount > parameters.length && !isOpenEnded) {
        return `it takes ${parameters.length} arguments, and ${positionalCount} are passed`;
    }

    const missingParameter = parameters.find(
        (parameter, index) =>
            parameter.isRequired && index >= positionalCount && !argumentNames.includes(parameter.name),
    );

    return missingParameter === undefined ? null : `its argument $${missingParameter.name} is required and not passed`;
};
