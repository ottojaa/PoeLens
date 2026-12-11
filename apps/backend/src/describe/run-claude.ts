import { spawn } from 'node:child_process';
import { join } from 'node:path';

// Runs the Claude Code CLI headless (`claude -p`) for one request. Flags and variables are the documented ones
// (code.claude.com/docs: cli-reference, permission-modes, mcp, authentication, env-vars, setup).

/** The name the PoeLens MCP server goes by in the run, which makes its tools `mcp__poelens__<tool>`. */
export const MCP_SERVER_NAME = 'poelens';

/** The most output kept from the process: its JSON result is small, and a runaway one must not fill memory. */
const MAX_OUTPUT = 1_000_000;

/** How long a stopped process gets to exit before it is killed outright. */
const KILL_GRACE_MS = 3000;

export interface ClaudeArgsInput {
    prompt: string;
    systemPrompt: string;
    mcpUrl: string;
    secret: string;
    maxTurns: number;
}

/**
 * The command line. The prompt comes first, right after `-p`: options that take several values (`--allowedTools`)
 * would otherwise swallow it. It always starts with fixed text, so it is never read as an option.
 *
 * - `--tools ""`: no built-in tool at all (no shell, files, edits or web).
 * - `--strict-mcp-config` with `--mcp-config`: the PoeLens server of this run and no other.
 * - `--allowedTools mcp__poelens__*` with `--permission-mode dontAsk`: its tools run without a prompt, and anything else
 *   is denied instead of waiting for an answer nobody can give.
 * - `--system-prompt` replaces Claude Code's own (coding) prompt.
 */
export function toClaudeArgs(input: ClaudeArgsInput): string[] {
    const mcpConfig = {
        mcpServers: { [MCP_SERVER_NAME]: { type: 'http', url: input.mcpUrl, headers: { Authorization: 'Bearer ' + input.secret } } },
    };

    return [
        '-p',
        input.prompt,
        '--output-format',
        'json',
        '--tools',
        '',
        '--strict-mcp-config',
        '--mcp-config',
        JSON.stringify(mcpConfig),
        '--allowedTools',
        `mcp__${MCP_SERVER_NAME}__*`,
        '--permission-mode',
        'dontAsk',
        '--system-prompt',
        input.systemPrompt,
        '--max-turns',
        String(input.maxTurns),
        '--no-session-persistence',
    ];
}

/**
 * The process's whole environment, built from nothing: the server's own variables (the database URL, the JWT secret)
 * never reach it. `HOME` (and `CLAUDE_CONFIG_DIR` in it) is a folder made empty for the run, so no settings, memory,
 * CLAUDE.md or login of the server's user is read, and nothing the run writes outlives it. `ANTHROPIC_API_KEY` is left out on
 * purpose: in `-p` it would win over the owner's token.
 */
export function toClaudeEnv(input: { token: string; home: string; path: string | undefined }): Record<string, string> {
    return {
        PATH: input.path ?? '/usr/local/bin:/usr/bin:/bin',
        HOME: input.home,
        CLAUDE_CONFIG_DIR: join(input.home, '.claude'),
        CLAUDE_CODE_OAUTH_TOKEN: input.token,
        CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
        CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
        CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
        DISABLE_UPDATES: '1',
    };
}

export type ClaudeOutcome =
    | { kind: 'exited'; code: number | null; stdout: string; stderr: string }
    | { kind: 'stopped' }
    | { kind: 'timedOut' }
    | { kind: 'notStarted'; error: Error };

export interface RunClaudeInput {
    bin: string;
    args: string[];
    env: Record<string, string>;
    cwd: string;
    /** Aborting it (the browser's Stop) kills the process. */
    signal: AbortSignal;
    timeoutMs: number;
}

function append(buffer: string, chunk: Buffer): string {
    return buffer.length >= MAX_OUTPUT ? buffer : (buffer + chunk.toString('utf8')).slice(0, MAX_OUTPUT);
}

/** Runs the CLI to its end, or kills it on Stop or after the timeout (SIGTERM, then SIGKILL if it lingers). */
export function runClaude(input: RunClaudeInput): Promise<ClaudeOutcome> {
    return new Promise((resolve) => {
        let stdout = '';
        let stderr = '';
        let ending: 'stopped' | 'timedOut' | null = null;
        const child = spawn(input.bin, input.args, { cwd: input.cwd, env: input.env, stdio: ['ignore', 'pipe', 'pipe'] });

        const end = (why: 'stopped' | 'timedOut') => {
            if (ending || child.exitCode !== null) return;

            ending = why;
            child.kill('SIGTERM');
            setTimeout(() => child.exitCode === null && child.signalCode === null && child.kill('SIGKILL'), KILL_GRACE_MS).unref();
        };

        const onAbort = () => end('stopped');
        const timer = setTimeout(() => end('timedOut'), input.timeoutMs);

        input.signal.addEventListener('abort', onAbort, { once: true });

        if (input.signal.aborted) end('stopped');

        child.stdout.on('data', (chunk: Buffer) => (stdout = append(stdout, chunk)));
        child.stderr.on('data', (chunk: Buffer) => (stderr = append(stderr, chunk)));

        const finish = (outcome: ClaudeOutcome) => {
            clearTimeout(timer);
            input.signal.removeEventListener('abort', onAbort);
            resolve(outcome);
        };

        child.on('error', (error) => finish({ kind: 'notStarted', error }));
        child.on('close', (code) => finish(ending ? { kind: ending } : { kind: 'exited', code, stdout, stderr }));
    });
}

/** The CLI's JSON result: its last message, and whether it counts the run as failed. Null when stdout is not that. */
export function parseClaudeResult(stdout: string): { text: string; isError: boolean } | null {
    try {
        const parsed: unknown = JSON.parse(stdout.trim());

        if (typeof parsed !== 'object' || parsed === null) return null;

        const record = parsed as Record<string, unknown>;

        return { text: typeof record['result'] === 'string' ? record['result'] : '', isError: record['is_error'] === true };
    } catch {
        return null;
    }
}
