import { AppError, BlocksSchema, type DescribeBody, type DescribeEvent, type DescribedPanel } from '@poelens/shared';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Kysely } from 'kysely';
import type { DescribeConfig } from '../config/env-schema.js';
import type { Database } from '../db/schema.js';
import { assertPanelsKnown } from '../services/dashboards/index.js';
import { closeJob, type DescribeJob } from './jobs.js';
import { SYSTEM_PROMPT, toUserPrompt } from './prompt.js';
import { parseClaudeResult, runClaude, toClaudeArgs, toClaudeEnv, type ClaudeOutcome } from './run-claude.js';

/** How long one request may take before it is stopped. */
export const DESCRIBE_TIMEOUT_MS = 180_000;

/** How many model turns one request may take: a panel is a handful of searches and one or two edits. */
const MAX_TURNS = 30;

export interface DescribeRun {
    db: Kysely<Database>;
    config: DescribeConfig;
    job: DescribeJob;
    body: DescribeBody;
    /** Where the run's MCP endpoint is, as the process on this machine reaches it. */
    mcpUrl: string;
    signal: AbortSignal;
    emit: (event: DescribeEvent) => void;
    log: (message: string, detail?: unknown) => void;
    timeoutMs?: number;
}

const sameContent = (a: DescribedPanel, b: DescribedPanel) => a.title === b.title && JSON.stringify(a.blocks) === JSON.stringify(b.blocks);

/** The draft, checked as a save would check it: the blocks' own schema, and items and categories the game has. */
async function toCheckedPanel(run: DescribeRun): Promise<DescribedPanel> {
    const { title, blocks } = run.job.draft.panel;
    const checked = BlocksSchema.parse(blocks);

    await assertPanelsKnown(run.db, run.body.game, [{ blocks: checked }]);

    return { title, blocks: checked };
}

/** What a finished process means for the browser. */
async function toEvent(run: DescribeRun, outcome: Exclude<ClaudeOutcome, { kind: 'stopped' }>): Promise<DescribeEvent> {
    if (outcome.kind === 'timedOut') return { type: 'failed', message: 'Claude took too long and was stopped. Try asking for less at once.' };

    if (outcome.kind === 'notStarted') {
        run.log('Claude Code could not be started', outcome.error);

        return { type: 'failed', message: 'Claude Code could not be started on the server.' };
    }

    const result = parseClaudeResult(outcome.stdout);

    if (outcome.code !== 0 || !result || result.isError) {
        run.log('Claude Code failed', { code: outcome.code, stderr: outcome.stderr.slice(-2000), result: result?.text });

        return { type: 'failed', message: result?.text ? 'Claude could not finish: ' + result.text : 'Claude stopped with an error. Try again.' };
    }

    const panel = await toCheckedPanel(run);

    if (sameContent(panel, run.body.panel)) return { type: 'failed', message: result.text || 'Claude made no change to the panel.' };

    return { type: 'done', panel, summary: result.text };
}

/**
 * Builds one panel from a request: runs Claude Code in an empty working folder, with an empty home folder, against the job's MCP endpoint, then sends
 * the panel it built (or why it could not). Nothing is saved: the panel goes to the editor, where Done saves it. A
 * stopped run sends nothing, because nobody is listening. The job and its folder end with the run, however it ends.
 */
export async function runDescribe(run: DescribeRun): Promise<void> {
    const root = await mkdtemp(join(tmpdir(), 'poelens-describe-'));
    const home = join(root, 'home');
    const work = join(root, 'work');

    try {
        await mkdir(home);
        await mkdir(work);
        run.emit({ type: 'step', text: 'Reading your request' });

        const outcome = await runClaude({
            bin: run.config.bin,
            args: toClaudeArgs({
                prompt: toUserPrompt(run.body),
                systemPrompt: SYSTEM_PROMPT,
                mcpUrl: run.mcpUrl,
                secret: run.job.secret,
                maxTurns: MAX_TURNS,
            }),
            env: toClaudeEnv({ token: run.config.token, home, path: process.env['PATH'] }),
            cwd: work,
            signal: run.signal,
            timeoutMs: run.timeoutMs ?? DESCRIBE_TIMEOUT_MS,
        });

        if (outcome.kind === 'stopped') return;

        run.emit(await toEvent(run, outcome));
    } catch (error) {
        run.log('Describe a panel failed', error);
        run.emit({
            type: 'failed',
            message: error instanceof AppError ? 'The panel Claude built is not valid: ' + error.message : 'Something went wrong. Try again.',
        });
    } finally {
        closeJob(run.job.id);
        await rm(root, { recursive: true, force: true });
    }
}
