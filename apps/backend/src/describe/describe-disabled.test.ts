import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { bearer, seedUser, signIn } from '../testing/auth-helpers.js';
import { buildTestApp } from '../testing/build-app.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';

// Without the owner's token, "Describe a panel" does not exist, even for the account it would be for. (Each test file
// runs in a process of its own, so this one's environment is not describe.test.ts's.)

describe.skipIf(SKIP_DB_TESTS)('Describe a panel, switched off', () => {
    let test: TestDatabase;
    let server: Awaited<ReturnType<typeof buildTestApp>>;
    let token: string;

    beforeAll(async () => {
        test = await createTestDatabase();
        Object.assign(process.env, { DATABASE_URL: test.url, CLAUDE_CODE_OAUTH_TOKEN: '', DESCRIBE_OWNER_EMAIL: 'owner@example.com' });
        server = await buildTestApp();
        await seedUser(test.db, { email: 'owner@example.com', role: 'admin' });
        token = (await signIn(server, 'owner@example.com')).accessToken;
    });

    afterAll(async () => {
        await server.close();
        await test.close();
    });

    it('answers every describe path with the 404 of a route that is not there', async () => {
        const unknown = await server.inject({ method: 'GET', url: '/no-such-route', headers: bearer(token) });
        const status = await server.inject({ method: 'GET', url: '/describe', headers: bearer(token) });
        const run = await server.inject({
            method: 'POST',
            url: '/describe',
            headers: bearer(token),
            payload: { game: 'poe2', prompt: 'links', panel: { title: '', unit: null, blocks: [] } },
        });
        const mcp = await server.inject({ method: 'POST', url: '/describe/mcp/x', payload: {} });

        for (const response of [status, run, mcp]) {
            expect(response.statusCode).toBe(404);
            expect(response.json()).toEqual({ ...unknown.json(), message: expect.stringContaining('not found') });
        }
    });
});
