import { randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import type { PanelDraft } from '../mcp/tools/draft.js';

/**
 * A "Describe a panel" request while Claude works on it. The Claude Code process reaches the job's MCP endpoint with
 * `secret`, which lives only in memory and only as long as the job: the endpoint answers nothing once the job ends.
 */
export interface DescribeJob {
    id: string;
    secret: string;
    userId: string;
    /** The panel being built; the job's tools replace it as they go. */
    draft: PanelDraft;
    /** Tells the browser what Claude is doing now. */
    step: (text: string) => void;
}

const jobs = new Map<string, DescribeJob>();

/** Starts a job, or answers null while one is running: the box is one person's, and one run at a time is plenty. */
export function openJob(input: Pick<DescribeJob, 'userId' | 'draft' | 'step'>): DescribeJob | null {
    if (jobs.size > 0) return null;

    const job: DescribeJob = { ...input, id: randomUUID(), secret: randomBytes(32).toString('base64url') };

    jobs.set(job.id, job);

    return job;
}

export function closeJob(id: string): void {
    jobs.delete(id);
}

/** The running job with this id, if the secret is its own (compared in constant time). */
export function findJob(id: string, secret: string): DescribeJob | undefined {
    const job = jobs.get(id);

    if (!job) return undefined;

    const expected = Buffer.from(job.secret);
    const given = Buffer.from(secret);

    return expected.length === given.length && timingSafeEqual(expected, given) ? job : undefined;
}
