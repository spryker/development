const TERMINAL_ESCAPE_SEQUENCES = /\u001B\[[0-9;?]*[A-Za-z]/g;
const CONTROL_CHARACTERS = /[\u0000-\u001F\u007F-\u009F]+/g;
const CONTROL_CHARACTERS_EXCEPT_TAB = /[\u0000-\u0008\u000A-\u001F\u007F-\u009F]+/g;
const INVISIBLE_FORMAT_CHARACTERS =
    /[\u00AD\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFE00-\uFE0F\uFEFF\u{E0001}\u{E0020}-\u{E007F}]/gu;
const CODE_POINT_DIGITS = 4;

const nameCodePoint = (character: string): string =>
    `<U+${character.codePointAt(0)!.toString(16).toUpperCase().padStart(CODE_POINT_DIGITS, '0')}>`;

export const toDisplayText = (text: string): string =>
    text
        .replace(TERMINAL_ESCAPE_SEQUENCES, '')
        .replace(INVISIBLE_FORMAT_CHARACTERS, '')
        .replace(CONTROL_CHARACTERS, ' ');

export const toDisplayLines = (text: string): string => text.split('\n').map(toDisplayText).join('\n');

export const toDisplayCode = (text: string): string =>
    text
        .replace(TERMINAL_ESCAPE_SEQUENCES, '')
        .replace(INVISIBLE_FORMAT_CHARACTERS, nameCodePoint)
        .replace(CONTROL_CHARACTERS_EXCEPT_TAB, ' ');
