import { colordx, extend } from '@colordx/core';
import namesPlugin from '@colordx/core/plugins/names';

const MAP_GET_CALL_PATTERN = /(^|[^.\w-])map-get\(/g;
const QUOTED_TEXT_PATTERN = /('(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*")/;
const PLAIN_QUOTED_TEXT_PATTERN = /^['"]([^'"\\]*)['"]$/;
const VALUE_TOKEN_PATTERN = /[$\w.-]+\(|#[0-9a-f]+(?![\w-])|[$@%.]?[\w-]+(?:\.[\w$-]+)*/gi;
const COLOR_TOKEN_PATTERN = /^(?:#[0-9a-f]+|[a-z]+)$/i;
const MISSING_LEADING_ZERO_PATTERN = /^(-?)\.(?=\d)/;

extend([namesPlugin]);

const normalizeToken = (token: string): string => {
    if (COLOR_TOKEN_PATTERN.test(token)) {
        const color = colordx(token);

        return color.isValid() ? color.toHex() : token;
    }

    return token.replace(MISSING_LEADING_ZERO_PATTERN, '$10.');
};

const removeTrailingCommasOfLists = (text: string): string => {
    const commaCountsOfOpenGroups: number[] = [];
    let result = '';

    for (const character of text) {
        if (character === '(') {
            commaCountsOfOpenGroups.push(0);
        } else if (character === ',' && commaCountsOfOpenGroups.length > 0) {
            commaCountsOfOpenGroups[commaCountsOfOpenGroups.length - 1]++;
        } else if (character === ')') {
            const commaCount = commaCountsOfOpenGroups.pop();

            if (result.endsWith(',') && (commaCount === undefined || commaCount > 1)) {
                result = result.slice(0, -1);
            }
        }

        result += character;
    }

    return result;
};

const normalizePunctuation = (text: string): string =>
    removeTrailingCommasOfLists(
        text
            .replace(/\(\s+/g, '(')
            .replace(/\s*,\s*/g, ',')
            .replace(/\s+\)/g, ')'),
    );

export const normalizeMapGetCalls = (value: string): string => value.replace(MAP_GET_CALL_PATTERN, '$1map.get(');

export const normalizeValueNotation = (value: string): string =>
    normalizeMapGetCalls(value)
        .split(QUOTED_TEXT_PATTERN)
        .map((part, index) =>
            index % 2 === 0
                ? normalizePunctuation(part.replace(VALUE_TOKEN_PATTERN, normalizeToken))
                : part.replace(PLAIN_QUOTED_TEXT_PATTERN, '"$1"'),
        )
        .join('');
