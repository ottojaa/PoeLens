import { DescribeEventSchema, type Block, type DescribeBody, type DescribeEvent } from '@poelens/shared';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runGameDataJob } from '../collector/game-data/job.js';
import { runCycle } from '../collector/runtime.js';
import { createPoeNinjaPoe2Adapter } from '../collector/sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../collector/store-pg.js';
import { seedUser, signIn } from '../testing/auth-helpers.js';
import { buildTestApp } from '../testing/build-app.js';
import { FakeGameDataSource } from '../testing/fake-game-data-source.js';
import { FakeNinja } from '../testing/fake-ninja.js';
import { buildTables, buildTree } from '../testing/game-data-fixture.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';

// "Describe a panel" against the built app, with `CLAUDE_BIN` pointing at a stand-in for the CLI (testing/fake-claude.mjs)
// that checks how it was started and plays a scripted session against the run's MCP endpoint. Claude is never called.

const OWNER = 'owner@example.com';
const FAKE_CLAUDE = join(__dirname, '../testing/fake-claude.mjs');

const emptyPanel: DescribeBody['panel'] = { title: '', unit: null, blocks: [] };

/** Every tool a run may call: price reads, game data and the guide (all read-only), and the edits of its one draft. */
const RUN_TOOLS = [
    'add_blocks',
    'find_gems',
    'get_ascendancy',
    'get_draft',
    'get_game_data_version',
    'get_gem',
    'get_gem_acquisition',
    'get_player_guide',
    'get_price_history',
    'get_prices',
    'get_quest_rewards',
    'get_top_movers',
    'move_block',
    'remove_block',
    'search_game_data',
    'search_items',
    'set_title',
    'update_block',
];

describe.skipIf(SKIP_DB_TESTS)('Describe a panel, with a stand-in for Claude Code', () => {
    let test: TestDatabase;
    let server: Awaited<ReturnType<typeof buildTestApp>>;
    let baseUrl: string;
    let ownerToken: string;
    let otherToken: string;

    beforeAll(async () => {
        test = await createTestDatabase();

        const adapter = createPoeNinjaPoe2Adapter({ leagues: ['Forbidden Rites'] });

        await runCycle({
            adapter: { ...adapter, plan: (known, categories) => adapter.plan(known, categories).filter((request) => request.category === 'Currency') },
            store: createPgCollectorStore(test.db),
            fetcher: new FakeNinja(),
            now: () => new Date(),
        });
        await runGameDataJob({
            db: test.db,
            source: new FakeGameDataSource({
                patchVersion: '9.1.0.3',
                schemaCreatedAt: 1_765_400_000,
                treeVersion: '9.1.0',
                tables: buildTables(),
                tree: buildTree(),
                mismatches: [],
            }),
        });
        Object.assign(process.env, { DATABASE_URL: test.url, CLAUDE_CODE_OAUTH_TOKEN: 'test-token', DESCRIBE_OWNER_EMAIL: OWNER, CLAUDE_BIN: FAKE_CLAUDE });
        server = await buildTestApp();
        await server.listen({ port: 0, host: '127.0.0.1' });
        baseUrl = `http://127.0.0.1:${(server.server.address() as AddressInfo).port}`;
        await seedUser(test.db, { email: OWNER });
        await seedUser(test.db, { email: 'admin@example.com', role: 'admin' });
        ownerToken = (await signIn(server, OWNER)).accessToken;
        otherToken = (await signIn(server, 'admin@example.com')).accessToken;
    });

    afterAll(async () => {
        await server.close();
        await test.close();
    });

    const itemId = async (name: string) => (await test.db.selectFrom('items').select('id').where('name', '=', name).executeTakeFirstOrThrow()).id;

    function post(body: DescribeBody, token = ownerToken, signal?: AbortSignal) {
        return fetch(baseUrl + '/describe', {
            method: 'POST',
            headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
            body: JSON.stringify(body),
            ...(signal ? { signal } : {}),
        });
    }

    const toEvents = (text: string): DescribeEvent[] =>
        text
            .split('\n')
            .filter((line) => line.trim())
            .map((line) => DescribeEventSchema.parse(JSON.parse(line)));

    async function describePanel(prompt: string, panel = emptyPanel): Promise<DescribeEvent[]> {
        const response = await post({ game: 'poe2', prompt, panel });

        expect(response.status).toBe(200);
        expect(response.headers.get('content-type')).toContain('application/x-ndjson');
        expect(response.headers.get('x-accel-buffering')).toBe('no');

        return toEvents(await response.text());
    }

    function lastEvent(events: DescribeEvent[]) {
        const last = events.at(-1);

        if (!last) throw new Error('No events');

        return last;
    }

    it('answers the status probe for the owner only, and 404 for everyone else', async () => {
        const status = (token?: string) => fetch(baseUrl + '/describe', token ? { headers: { authorization: 'Bearer ' + token } } : {});

        expect(await (await status(ownerToken)).json()).toEqual({ available: true });
        expect((await status(otherToken)).status).toBe(404);
        expect((await status()).status).toBe(404);
    });

    it("refuses another user's request (even an admin's) as a missing route, and runs nothing", async () => {
        const response = await post({ game: 'poe2', prompt: 'links', panel: emptyPanel }, otherToken);

        expect(response.status).toBe(404);
        expect((await post({ game: 'poe2', prompt: 'links', panel: emptyPanel }, 'not-a-token')).status).toBe(404);
    });

    it('builds an empty panel from a request: steps, then the panel, and nothing saved', async () => {
        const events = await describePanel('Links to poe2db and craftofexile');
        const steps = events.filter((event) => event.type === 'step').map((event) => event.text);
        const done = lastEvent(events);

        expect(steps).toEqual(['Reading your request', 'Naming the panel “Links”', 'Adding a Text block']);
        expect(done).toMatchObject({ type: 'done', summary: 'Added links to poe2db and Craft of Exile.' });

        if (done.type !== 'done') return;

        expect(done.panel.title).toBe('Links');
        expect(done.panel.blocks.map((block) => (block.type === 'text' ? block.markdown : block.type))).toEqual([
            '- [poe2db](https://poe2db.tw/us/)',
            '- [Craft of Exile](https://www.craftofexile.com/?game=poe2)',
        ]);
        expect(await test.db.selectFrom('dashboards').selectAll().execute()).toEqual([]);
    });

    it('builds Price blocks priced in another item, by exact name', async () => {
        const done = lastEvent(await describePanel('Chaos/Exalted and Annul/Exalt ratios'));
        const exalted = await itemId('Exalted Orb');

        expect(done.type).toBe('done');

        if (done.type !== 'done') return;

        expect(done.panel.blocks).toMatchObject([
            { type: 'price', items: [await itemId('Chaos Orb')], quote: exalted, display: 'row' },
            { type: 'price', items: [await itemId('Orb of Annulment')], quote: exalted },
        ]);
    });

    it('gives the run the game data and the player guide, read-only, and nothing of what the user has stored', async () => {
        const answer = lastEvent(await describePanel('which tools do you have'));

        // The stand-in lists the tools and changes nothing, so the list comes back as the answer.
        expect(answer).toEqual({ type: 'failed', message: RUN_TOOLS.join(', ') });
    });

    it('builds a panel for a build from the game data and the guide, with items as Price blocks', async () => {
        const events = await describePanel('A levelling panel for my Dusk Cleaver assassin');
        const steps = events.filter((event) => event.type === 'step').map((event) => event.text);
        const done = lastEvent(events);

        expect(steps).toEqual([
            'Reading your request',
            'Reading the player guide on levelling',
            'Looking up “dusk cleaver” in the game data',
            'Reading the gem “Dusk Cleaver”',
            'Finding where to get “Dusk Cleaver”',
            'Reading the ascendancy “Nightblade”',
            'Finding “Chaos Orb”',
            'Naming the panel “Dusk Cleaver”',
            'Adding a Heading block, a Text block and a Price block',
        ]);
        expect(done).toMatchObject({
            type: 'done',
            panel: {
                title: 'Dusk Cleaver',
                blocks: [
                    { type: 'heading', text: 'Gems' },
                    { type: 'text', markdown: 'Dusk Cleaver: skill gem, tier 3, from character level 8' },
                    { type: 'price', items: [await itemId('Chaos Orb')] },
                ],
            },
        });
    });

    it('changes an existing panel, keeping its blocks and their ids', async () => {
        const price: Block = { id: 'b-price', type: 'price', v: 1, items: [await itemId('Divine Orb')], quote: null, display: 'row', range: '7d' };
        const note: Block = { id: 'b-note', type: 'text', v: 1, markdown: 'Keep this' };
        const done = lastEvent(await describePanel('show them as cards', { title: 'Mine', unit: 'exalted', blocks: [price, note] }));

        expect(done).toMatchObject({ type: 'done', panel: { title: 'Mine', blocks: [{ ...price, display: 'card' }, note] } });
    });

    it('says what went wrong when Claude changes nothing, fails, or cannot find an item', async () => {
        expect(lastEvent(await describePanel('what is the meaning of life'))).toEqual({
            type: 'failed',
            message: 'That is not something a dashboard panel can show, so I changed nothing.',
        });
        expect(lastEvent(await describePanel('unknown item please'))).toEqual({ type: 'failed', message: 'I could not find an item called Zzyzx Orb.' });
        expect(lastEvent(await describePanel('crash'))).toEqual({ type: 'failed', message: 'Claude could not finish: API Error: 500 Internal server error' });
    });

    it('runs one request at a time, stops the process when the browser stops reading, and then takes the next', async () => {
        const controller = new AbortController();
        const response = await post({ game: 'poe2', prompt: 'hang', panel: emptyPanel }, ownerToken, controller.signal);
        const reader = response.body!.getReader();
        let seen = '';

        while (!seen.includes('Reading the panel')) {
            const { done, value } = await reader.read();

            // A stream that has ended keeps answering at once, so reading on would spin forever and block even the test's timeout.
            if (done) throw new Error('The stream ended before the run read the panel: ' + seen);

            seen += new TextDecoder().decode(value);
        }

        expect((await post({ game: 'poe2', prompt: 'links', panel: emptyPanel })).status).toBe(409);

        controller.abort();

        // The job ends only once the process has exited, so the next request is taken only after the kill.
        const deadline = Date.now() + 8000;
        let status = 409;

        while (status === 409 && Date.now() < deadline) {
            await new Promise((resolve) => setTimeout(resolve, 100));
            const next = await post({ game: 'poe2', prompt: 'links', panel: emptyPanel });

            status = next.status;
            await next.text();
        }

        expect(status).toBe(200);
    });

    it("refuses the run's MCP endpoint without the run's secret", async () => {
        const call = (path: string, authorization?: string) =>
            fetch(baseUrl + path, {
                method: 'POST',
                headers: { 'content-type': 'application/json', ...(authorization ? { authorization } : {}) },
                body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
            });

        expect((await call('/describe/mcp/00000000-0000-0000-0000-000000000000')).status).toBe(404);
        expect((await call('/describe/mcp/00000000-0000-0000-0000-000000000000', 'Bearer ' + 'a'.repeat(43))).status).toBe(404);
        expect((await fetch(baseUrl + '/describe/mcp/x')).status).toBe(404);
    });
});
