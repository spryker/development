import { spawn } from 'node:child_process';

interface ProcessOptions {
    executable: string;
    argumentList: string[];
    timeoutMilliseconds: number;
    workingDirectory?: string;
    environment?: NodeJS.ProcessEnv;
    input?: string;
}

export interface FinishedProcess {
    output: Buffer;
    errorOutput: string;
    exitCode: number | null;
    signal: NodeJS.Signals | null;
    isTimedOut: boolean;
    startFailure: string | null;
}

export const runProcess = (options: ProcessOptions): Promise<FinishedProcess> =>
    new Promise((resolve) => {
        const outputChunks: Buffer[] = [];
        const errorChunks: Buffer[] = [];
        let isTimedOut = false;
        let isFinished = false;
        const child = spawn(options.executable, options.argumentList, {
            cwd: options.workingDirectory,
            env: { ...process.env, ...options.environment },
            stdio: ['pipe', 'pipe', 'pipe'],
        });
        const timer = setTimeout(() => {
            isTimedOut = true;
            child.kill('SIGKILL');
            child.stdout.destroy();
            child.stderr.destroy();
        }, options.timeoutMilliseconds);
        const finish = (exitCode: number | null, signal: NodeJS.Signals | null, startFailure: string | null): void => {
            if (isFinished) {
                return;
            }

            isFinished = true;
            clearTimeout(timer);
            resolve({
                output: Buffer.concat(outputChunks),
                errorOutput: Buffer.concat(errorChunks).toString('utf8'),
                exitCode,
                signal,
                isTimedOut,
                startFailure,
            });
        };

        child.stdout.on('data', (chunk: Buffer) => outputChunks.push(chunk));
        child.stderr.on('data', (chunk: Buffer) => errorChunks.push(chunk));
        child.stdin.on('error', () => undefined);
        child.on('error', (error) => finish(null, null, error.message));
        child.on('close', (exitCode, signal) => finish(exitCode, signal, null));
        child.stdin.end(options.input ?? '');
    });
