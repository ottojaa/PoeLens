import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { DashboardsResponseSchema, type Dashboard } from '@poelens/shared';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runCycle } from '../collector/runtime.js';
import { createPoeNinjaPoe2Adapter } from '../collector/sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../collector/store-pg.js';
import { createApiToken } from '../services/api-tokens/index.js';
import { addCategories } from '../services/categories/index.js';
import { bearer, seedUser, signIn } from '../testing/auth-helpers.js';
import { buildTestApp } from '../testing/build-app.js';
import { FakeNinja } from '../testing/fake-ninja.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';

interface ToolAnswer {
    text: string;
    isError: boolean;
}

describe.skipIf(SKIP_DB_TESTS)('the MCP dashboard tools, through the SDK client against the built app', () => {
    let test: TestDatabase;
    let server: Awaited<ReturnType<typeof buildTestApp>>;
    let client: Client;
    let sessionToken: string;

    beforeAll(async () => {
        test = await createTestDatabase();

        const adapter = createPoeNinjaPoe2Adapter({ leagues: ['Forbidden Rites'] });

        await runCycle({
            adapter: { ...adapter, plan: (known, categories) => adapter.plan(known, categories).filter((request) => request.category === 'Currency') },
            store: createPgCollectorStore(test.db),
            fetcher: new FakeNinja(),
            now: () => new Date(),
        });
        process.env.DATABASE_URL = test.url;
        server = await buildTestApp();
        await server.listen({ port: 0, host: '127.0.0.1' });

        const userId = await seedUser(test.db, { email: 'builder@example.com' });
        const { secret } = await createApiToken(test.db, { userId, name: 'dashboards test', sessionIssuedAt: Math.floor(Date.now() / 1000) });
        const url = new URL(`http://127.0.0.1:${(server.server.address() as AddressInfo).port}/mcp`);

        client = new Client({ name: 'dashboards-test', version: '1.0.0' });
        await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer ' + secret } } }));
        sessionToken = (await signIn(server, 'builder@example.com')).accessToken;
    });

    afterAll(async () => {
        await client.close();
        await server.close();
        await test.close();
    });

    async function ask(name: string, args: Record<string, unknown>): Promise<ToolAnswer> {
        const result = await client.callTool({ name, arguments: args });
        const content = result.content as { type: string; text: string }[];

        return { text: content.map((part) => part.text).join('\n'), isError: result.isError === true };
    }

    /** The dashboards as the web app reads them. */
    async function webDashboards(): Promise<Dashboard[]> {
        const response = await server.inject({ method: 'GET', url: '/dashboards?game=poe2', headers: bearer(sessionToken) });

        return DashboardsResponseSchema.parse(response.json()).dashboards;
    }

    async function current(): Promise<Dashboard> {
        const [dashboard] = await webDashboards();

        if (!dashboard) throw new Error('No dashboard');

        return dashboard;
    }

    const itemId = async (name: string) => (await test.db.selectFrom('items').select('id').where('name', '=', name).executeTakeFirstOrThrow()).id;
    const blockIdAt = async (panelTitle: string, index: number) =>
        (await current()).panels.find((panel) => panel.title === panelTitle)?.blocks[index]?.id ?? '';

    it('lists the dashboards with ids and revisions, the starter included before it is stored', async () => {
        const starter = await current();
        const answer = await ask('list_dashboards', {});

        expect(answer.isError).toBe(false);
        expect(answer.text).toContain(`Dashboard "${starter.name}" (id ${starter.id}, revision 0):`);
        expect(answer.text).toContain(`(id ${starter.panels[0]?.id})`);
    });

    it('creates a panel with each block type, which the web app then shows', async () => {
        const starter = await current();
        const created = await ask('create_panel', {
            dashboard: starter.id,
            revision: 0,
            title: 'Built by Claude',
            blocks: [
                { type: 'heading', text: 'Ratios' },
                { type: 'price', items: ['chaos orb'], quote: 'Exalted Orb' },
                { type: 'list', category: 'currency', rank: 'risers', limit: 3 },
                { type: 'text', markdown: '[poe2db](https://poe2db.tw/us/)\n\n[Craft of Exile](https://www.craftofexile.com/)' },
            ],
        });

        expect(created.isError).toBe(false);
        expect(created.text).toContain('Created panel "Built by Claude". Dashboard "' + starter.name + '" is now at revision 1.');
        expect(created.text).toMatch(/Price: Chaos Orb, in Exalted Orb, as row/);

        const panel = (await current()).panels.find((candidate) => candidate.title === 'Built by Claude');

        expect(panel?.blocks).toMatchObject([
            { type: 'heading', text: 'Ratios' },
            { type: 'price', items: [await itemId('Chaos Orb')], quote: await itemId('Exalted Orb'), display: 'row' },
            { type: 'list', scope: { categories: ['Currency'] }, rank: 'risers', limit: 3 },
            { type: 'text', markdown: '[poe2db](https://poe2db.tw/us/)' },
            { type: 'text', markdown: '[Craft of Exile](https://www.craftofexile.com/)' },
        ]);
        expect(panel && panel.y).toBeGreaterThan(0);
    });

    it('adds, changes, moves and removes blocks, one revision each', async () => {
        const dashboard = await current();
        const panelId = dashboard.panels.find((panel) => panel.title === 'Built by Claude')?.id;
        const added = await ask('add_blocks', {
            dashboard: dashboard.id,
            revision: 1,
            panel: panelId,
            blocks: [{ type: 'price', items: ['Divine Orb'] }],
            index: 0,
        });

        expect(added.text).toContain('Added a Price block. Dashboard');
        expect(added.text).toContain('revision 2');

        const divineBlock = await blockIdAt('Built by Claude', 0);
        const changed = await ask('update_block', { dashboard: dashboard.id, revision: 2, block: divineBlock, changes: { display: 'card', name: 'Div' } });

        expect(changed.isError).toBe(false);
        expect((await current()).panels.find((panel) => panel.id === panelId)?.blocks[0]).toMatchObject({ id: divineBlock, display: 'card', name: 'Div' });

        await ask('move_block', { dashboard: dashboard.id, revision: 3, block: divineBlock, index: 5 });

        expect(await blockIdAt('Built by Claude', 5)).toBe(divineBlock);

        const removed = await ask('remove_block', { dashboard: dashboard.id, revision: 4, block: divineBlock });

        expect(removed.text).toContain('revision 5');
        expect((await current()).panels.find((panel) => panel.id === panelId)?.blocks.map((block) => block.id)).not.toContain(divineBlock);

        const read = await ask('get_panel', { dashboard: dashboard.id, panel: panelId });

        expect(read.text).toContain('List: Currency, risers over 24h, top 3');
    });

    it('lists a category discovered at run time by its label, and names it among the known ones', async () => {
        await addCategories(test.db, 'poe2', [{ id: 'Echoes', label: 'Echoes & Omens', endpoint: 'exchange', group: 'economy' }], new Date());

        const add = async (category: string) => {
            const { id, revision, panels } = await current();

            return ask('add_blocks', { dashboard: id, revision, panel: panels[0]?.id, blocks: [{ type: 'list', category }] });
        };

        expect((await add('echoes')).text).toContain('List: Echoes & Omens, by price');
        expect((await add('Bogus')).text).toMatch(/^Unknown category "Bogus"\. .* or one of: Currency, .*, Echoes\./);
    });

    it('refuses a change on a stale revision and changes nothing', async () => {
        const before = await current();
        const stale = await ask('add_blocks', {
            dashboard: before.id,
            revision: before.revision - 1,
            panel: before.panels[0]?.id,
            blocks: [{ type: 'heading', text: 'Late' }],
        });

        expect(stale.isError).toBe(true);
        expect(stale.text).toContain(`changed since revision ${before.revision - 1}`);
        expect(stale.text).toContain('Nothing was changed');
        expect(await current()).toEqual(before);
    });

    it('refuses an item name that is not exact, and a field of another block type, without writing', async () => {
        const before = await current();
        const panelId = before.panels[0]?.id;
        const inexact = await ask('add_blocks', {
            dashboard: before.id,
            revision: before.revision,
            panel: panelId,
            blocks: [{ type: 'price', items: ['Chaos Or'] }],
        });
        const foreign = await ask('update_block', {
            dashboard: before.id,
            revision: before.revision,
            block: await blockIdAt('Built by Claude', 0),
            changes: { items: ['Divine Orb'] },
        });

        expect(inexact.text).toContain('is not an exact item name');
        expect(inexact.text).toContain('Chaos Orb');
        expect(foreign.isError).toBe(true);
        expect(foreign.text).toContain('A heading block has no items');
        expect(await current()).toEqual(before);
    });

    it('names the panels there are for an unknown panel id', async () => {
        const dashboard = await current();
        const answer = await ask('add_blocks', {
            dashboard: dashboard.id,
            revision: dashboard.revision,
            panel: 'nope',
            blocks: [{ type: 'heading', text: 'x' }],
        });

        expect(answer.isError).toBe(true);
        expect(answer.text).toContain('No panel "nope"');
        expect(answer.text).toContain('"Built by Claude"');
    });
});
