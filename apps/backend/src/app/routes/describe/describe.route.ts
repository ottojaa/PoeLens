import { ConflictError, DescribeBodySchema, DescribeStatusSchema, type DescribeBody, type DescribeEvent } from '@poelens/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { AddressInfo } from 'node:net';
import { PassThrough } from 'node:stream';
import { toDescribeConfig, type DescribeConfig } from '../../../config/env-schema.js';
import { env } from '../../../config/env.js';
import { db } from '../../../db/kysely.js';
import { runDescribe } from '../../../describe/describe.js';
import { findJob, openJob } from '../../../describe/jobs.js';
import { isDescribeOwner } from '../../../describe/owner.js';
import { toStepText } from '../../../describe/steps.js';
import { serveMcp } from '../../../mcp/handler.js';
import { createDraftMcpServer } from '../../../mcp/server.js';

/** A blank line this often keeps a quiet stream open through nginx's read timeout (60 s by default). */
const HEARTBEAT_MS = 15_000;

const BEARER = /^Bearer ([A-Za-z0-9_-]{43})$/;

/**
 * Whether the request comes from the owner's signed-in session. Anyone else, signed in or not, is told the route does
 * not exist, so the feature cannot be told apart from a server where it is switched off.
 */
async function isOwnerRequest(fastify: FastifyInstance, config: DescribeConfig, request: FastifyRequest): Promise<boolean> {
    try {
        await fastify.authenticate(request);
    } catch {
        return false;
    }

    return isDescribeOwner(db, request.user.id, config.ownerEmail);
}

/** The running job a request to its MCP endpoint is for, when it carries that job's secret. */
function findRequestJob(request: FastifyRequest<{ Params: { job: string } }>) {
    const secret = BEARER.exec(request.headers.authorization ?? '')?.[1];

    return secret ? findJob(request.params.job, secret) : undefined;
}

/** The port this server listens on, which the Claude Code process on the same machine calls back on. */
function toOwnPort(fastify: FastifyInstance): number {
    const address = fastify.server.address() as AddressInfo | string | null;

    return address && typeof address === 'object' ? address.port : env.PORT;
}

function startStream(fastify: FastifyInstance, config: DescribeConfig, request: FastifyRequest<{ Body: DescribeBody }>, reply: FastifyReply) {
    const stream = new PassThrough();
    const write = (event: DescribeEvent) => stream.write(JSON.stringify(event) + '\n');
    const job = openJob({
        userId: request.user.id,
        draft: { game: request.body.game, panel: request.body.panel },
        step: (text) => write({ type: 'step', text }),
    });

    if (!job) throw new ConflictError('Claude is already building a panel: wait for it or stop it');

    const controller = new AbortController();
    const heartbeat = setInterval(() => stream.write('\n'), HEARTBEAT_MS);

    // The browser's Stop closes the connection; so does a finished answer, when there is nothing left to stop.
    reply.raw.on('close', () => controller.abort());

    void runDescribe({
        db,
        config,
        job,
        body: request.body,
        mcpUrl: `http://127.0.0.1:${toOwnPort(fastify)}/describe/mcp/${job.id}`,
        signal: controller.signal,
        emit: write,
        log: (message, detail) => request.log.error({ detail }, message),
    }).finally(() => {
        clearInterval(heartbeat);
        stream.end();
    });

    return stream;
}

/**
 * "Describe a panel": Claude Code builds a panel on the server, on the owner's own subscription. Only registered when
 * the owner's token and account are configured; without them these paths do not exist.
 */
export default async function (fastify: FastifyInstance) {
    const config = toDescribeConfig(env);

    if (!config) return;

    fastify.get('/', { schema: { hide: true, response: { 200: DescribeStatusSchema } } }, async (request, reply) =>
        (await isOwnerRequest(fastify, config, request)) ? { available: true as const } : reply.callNotFound(),
    );

    fastify.post<{ Body: DescribeBody }>('/', { schema: { hide: true, body: DescribeBodySchema } }, async (request, reply) => {
        if (!(await isOwnerRequest(fastify, config, request))) return reply.callNotFound();

        const stream = startStream(fastify, config, request, reply);

        // nginx would hold the stream back until it ends without the last header.
        return reply
            .header('content-type', 'application/x-ndjson; charset=utf-8')
            .header('cache-control', 'no-store')
            .header('x-accel-buffering', 'no')
            .send(stream);
    });

    // The MCP endpoint of one running request: only its Claude Code process holds the secret, and only while it runs.
    fastify.post<{ Params: { job: string } }>('/mcp/:job', { schema: { hide: true } }, async (request, reply) => {
        const job = findRequestJob(request);

        if (!job) return reply.callNotFound();

        const step = toStepText(request.body);

        if (step) job.step(step);

        const principal = { userId: job.userId, via: 'describe' as const, credentialId: job.id };

        await serveMcp(
            request,
            reply,
            createDraftMcpServer({ db, principal, draft: job.draft, log: (error) => request.log.error({ err: error }, 'MCP tool failed') }),
        );
    });

    // Stateless, as `/mcp` is: there is no session to stream from or to end. Without the job's secret, not even that.
    const notAllowed = async (request: FastifyRequest<{ Params: { job: string } }>, reply: FastifyReply) => {
        if (!findRequestJob(request)) return reply.callNotFound();

        return reply.header('allow', 'POST').status(405).send({ statusCode: 405, error: 'METHOD_NOT_ALLOWED', message: 'Use POST' });
    };

    fastify.get('/mcp/:job', { schema: { hide: true } }, notAllowed);
    fastify.delete('/mcp/:job', { schema: { hide: true } }, notAllowed);
}
