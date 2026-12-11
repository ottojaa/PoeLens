import { describe, expect, it } from 'vitest';
import { parseClaudeResult, runClaude, toClaudeArgs, toClaudeEnv } from './run-claude.js';

const input = {
    prompt: 'Request for the panel: links',
    systemPrompt: 'Build a panel.',
    mcpUrl: 'http://127.0.0.1:3100/describe/mcp/job',
    secret: 's3cret',
    maxTurns: 30,
};

/** Runs node with a script, as a stand-in process. */
function runNode(script: string, options: { signal?: AbortSignal; timeoutMs?: number } = {}) {
    return runClaude({
        bin: process.execPath,
        args: ['-e', script],
        env: { PATH: process.env['PATH'] ?? '' },
        cwd: process.cwd(),
        signal: options.signal ?? new AbortController().signal,
        timeoutMs: options.timeoutMs ?? 10_000,
    });
}

describe('the Claude Code command line', () => {
    it('turns off every built-in tool and allows only the PoeLens MCP server of this run', () => {
        const args = toClaudeArgs(input);
        const after = (flag: string) => args[args.indexOf(flag) + 1];

        expect(args.slice(0, 2)).toEqual(['-p', input.prompt]);
        expect(after('--tools')).toBe('');
        expect(args).toContain('--strict-mcp-config');
        expect(JSON.parse(after('--mcp-config') ?? '')).toEqual({
            mcpServers: { poelens: { type: 'http', url: input.mcpUrl, headers: { Authorization: 'Bearer s3cret' } } },
        });
        expect(after('--allowedTools')).toBe('mcp__poelens__*');
        expect(after('--permission-mode')).toBe('dontAsk');
        expect(after('--output-format')).toBe('json');
        expect(after('--system-prompt')).toBe('Build a panel.');
        expect(after('--max-turns')).toBe('30');
        expect(args).toContain('--no-session-persistence');
        expect(args.some((arg) => /bypassPermissions|dangerously/.test(arg))).toBe(false);
    });

    it('gives the process only the token, an empty home and the switches that keep it quiet', () => {
        const env = toClaudeEnv({ token: 'tok', home: '/tmp/run/home', path: '/usr/bin' });

        expect(env).toEqual({
            PATH: '/usr/bin',
            HOME: '/tmp/run/home',
            CLAUDE_CONFIG_DIR: '/tmp/run/home/.claude',
            CLAUDE_CODE_OAUTH_TOKEN: 'tok',
            CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1',
            CLAUDE_CODE_DISABLE_CLAUDE_MDS: '1',
            CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1',
            DISABLE_UPDATES: '1',
        });
    });
});

describe('running the process', () => {
    it('collects its output and exit code', async () => {
        expect(await runNode('process.stdout.write("out"); process.stderr.write("err"); process.exit(2)')).toEqual({
            kind: 'exited',
            code: 2,
            stdout: 'out',
            stderr: 'err',
        });
    });

    it('kills it on Stop', async () => {
        const controller = new AbortController();
        const running = runNode('setInterval(() => {}, 1000)', { signal: controller.signal });

        setTimeout(() => controller.abort(), 100);

        expect(await running).toEqual({ kind: 'stopped' });
    });

    it('kills it after the timeout, even when it ignores SIGTERM', async () => {
        const started = Date.now();

        expect(await runNode('process.on("SIGTERM", () => {}); setInterval(() => {}, 1000)', { timeoutMs: 100 })).toEqual({ kind: 'timedOut' });
        expect(Date.now() - started).toBeLessThan(6000);
    });

    it('says when the executable is missing', async () => {
        const outcome = await runClaude({
            bin: '/nonexistent/claude',
            args: [],
            env: {},
            cwd: process.cwd(),
            signal: new AbortController().signal,
            timeoutMs: 1000,
        });

        expect(outcome.kind).toBe('notStarted');
    });
});

describe('the JSON result', () => {
    it('reads the result text and the error flag, and nothing from anything else', () => {
        expect(parseClaudeResult('{"type":"result","is_error":false,"result":"Built it."}\n')).toEqual({ text: 'Built it.', isError: false });
        expect(parseClaudeResult('{"is_error":true,"result":"API Error"}')).toEqual({ text: 'API Error', isError: true });
        expect(parseClaudeResult('not json')).toBeNull();
        expect(parseClaudeResult('')).toBeNull();
    });
});
