import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toDisplayCode, toDisplayText } from '../display-text.mts';

describe('a text from a project or core file shown in the terminal', () => {
    it('loses its terminal sequences, invisible characters and line breaks', () => {
        assert.equal(
            toDisplayText('\u001B[31mred\u001B[0m\u00AD\u061C\uFE0F\u{E0041}\nnext\u202Eline'),
            'red nextline',
        );
    });

    it('keeps its tabs as code and names its invisible characters', () => {
        assert.equal(toDisplayCode('\tcode\u202E\u{E0041}\u001B[2J\r'), '\tcode<U+202E><U+E0041> ');
    });
});
