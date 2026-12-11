import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApiToken } from '../services/api-tokens/index.js';
import { seedUser } from '../testing/auth-helpers.js';
import { buildTestApp } from '../testing/build-app.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';
import { GUIDE_TOPICS, toGuideDocument } from './guide/topics.js';

/** The server instructions are read on every connection, so they are held to a budget. */
const INSTRUCTIONS_WORD_BUDGET = 400;

describe.skipIf(SKIP_DB_TESTS)('the player guide, through the SDK client against the built app', () => {
    let test: TestDatabase;
    let server: Awaited<ReturnType<typeof buildTestApp>>;
    let client: Client;

    async function ask(args: Record<string, unknown>): Promise<{ text: string; isError: boolean }> {
        const result = await client.callTool({ name: 'get_player_guide', arguments: args });
        const content = result.content as { type: string; text: string }[];

        return { text: content.map((part) => part.text).join('\n'), isError: result.isError === true };
    }

    beforeAll(async () => {
        test = await createTestDatabase();
        process.env.DATABASE_URL = test.url;
        server = await buildTestApp();
        await server.listen({ port: 0, host: '127.0.0.1' });

        const userId = await seedUser(test.db, { email: 'player@example.com' });
        const { secret } = await createApiToken(test.db, { userId, name: 'guide test', sessionIssuedAt: Math.floor(Date.now() / 1000) });
        const url = new URL(`http://127.0.0.1:${(server.server.address() as AddressInfo).port}/mcp`);

        client = new Client({ name: 'guide-test', version: '1.0.0' });
        await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer ' + secret } } }));
    });

    afterAll(async () => {
        await client.close();
        await server.close();
        await test.close();
    });

    it('sends the player rules with the price, dashboard and game-data instructions, within the word budget', () => {
        const instructions = client.getInstructions() ?? '';

        expect(instructions).toContain('Items can be given by name or by numeric id.');
        expect(instructions).toContain('To change a dashboard: list_dashboards');
        expect(instructions).toContain('get_gem, find_gems');
        expect(instructions).toContain('The user is an experienced PoE2 player');
        expect(instructions).toContain('This is PoE2, not PoE1');
        expect(instructions).toContain('return at most three picks, best first');
        expect(instructions).toContain('read that topic with get_player_guide');
        expect(instructions.split(/\s+/).length).toBeLessThanOrEqual(INSTRUCTIONS_WORD_BUDGET);
    });

    it('lists the topics, one line each, and none of their bodies, when no topic is given', async () => {
        const answer = await ask({});
        const lines = answer.text.split('\n');

        expect(answer.isError).toBe(false);
        expect(lines).toHaveLength(GUIDE_TOPICS.length + 1);

        for (const topic of GUIDE_TOPICS) {
            expect(lines).toContain(`- ${topic.id}: ${topic.summary}`);
        }
    });

    it('returns exactly one topic per call', async () => {
        for (const topic of GUIDE_TOPICS) {
            const answer = await ask({ topic: topic.id });

            expect(answer).toEqual({ isError: false, text: toGuideDocument(topic) });
            expect(answer.text.match(/^# /gm)).toHaveLength(1);
        }
    });

    it('refuses a topic it does not have', async () => {
        const answer = await ask({ topic: 'mapping' });

        expect(answer.isError).toBe(true);
    });

    it('lists one resource per topic and reads each as the same document the tool returns', async () => {
        const { resources } = await client.listResources();

        expect(resources.map((resource) => resource.uri).sort()).toEqual(GUIDE_TOPICS.map((topic) => `poelens://guide/${topic.id}`).sort());

        for (const topic of GUIDE_TOPICS) {
            const uri = `poelens://guide/${topic.id}`;
            const listed = resources.find((resource) => resource.uri === uri);
            const { contents } = await client.readResource({ uri });

            expect(listed).toMatchObject({ mimeType: 'text/markdown', description: topic.summary });
            expect(contents).toEqual([{ uri, mimeType: 'text/markdown', text: toGuideDocument(topic) }]);
        }
    });
});
