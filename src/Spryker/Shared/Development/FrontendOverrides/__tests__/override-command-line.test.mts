import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseOverrideCommandLine } from '../override-command-line.mts';

describe('the command line', () => {
    it('reports in text for every file by default', () => {
        const commandLine = parseOverrideCommandLine([]);

        assert.equal(commandLine.format, 'text');
        assert.deepEqual(commandLine.fileFilters, []);
    });

    it('accepts a value after a space and after an equals sign', () => {
        const report = parseOverrideCommandLine(['--format=json', 'cart.twig']);
        const list = parseOverrideCommandLine(['--format', 'text']);

        assert.equal(report.format, 'json');
        assert.deepEqual(report.fileFilters, ['cart.twig']);
        assert.equal(list.format, 'text');
    });

    it('refuses the options of a span between two revisions, which the report no longer has', () => {
        for (const option of ['--from', '--to', '--from-lock', '--history-dir']) {
            assert.throws(
                () => parseOverrideCommandLine([option, 'HEAD']),
                new RegExp(`"${option}" is not a known option`),
            );
        }
    });

    it('refuses an unknown option, an unknown format and a missing value', () => {
        assert.throws(() => parseOverrideCommandLine(['--fix']), /"--fix" is not a known option/);
        assert.throws(() => parseOverrideCommandLine(['--format=xml']), /"xml" of --format/);
        assert.throws(() => parseOverrideCommandLine(['--format']), /--format needs a value/);
    });
});
