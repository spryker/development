import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createTemporaryDirectory } from './helpers/test-project.mts';

const TOOL_DIRECTORY = fileURLToPath(new URL('..', import.meta.url));

describe('the entry file', () => {
    it('prints the help', () => {
        const result = spawnSync(process.execPath, [join(TOOL_DIRECTORY, 'overrides.mts'), '--help'], {
            encoding: 'utf8',
        });

        assert.equal(result.status, 0);
        assert.match(result.stdout, /^Usage: vendor\/bin\/frontend-overrides/);
    });

    it('asks for npm install when an npm package is missing', (context) => {
        const directory = createTemporaryDirectory(context);

        cpSync(TOOL_DIRECTORY, directory, { recursive: true });

        const result = spawnSync(process.execPath, [join(directory, 'overrides.mts'), '--help'], {
            cwd: directory,
            encoding: 'utf8',
        });

        assert.equal(result.status, 1);
        assert.match(result.stderr, /^frontend-overrides failed\. The npm package ".+" .* is not installed/);
        assert.match(result.stderr, /docker\/sdk cli npm install/);
    });
});
