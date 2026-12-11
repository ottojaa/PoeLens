import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { GGG_DISCLAIMER } from '@poelens/shared';
import { sql } from 'kysely';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { runGameDataJob } from '../collector/game-data/job.js';
import { createApiToken } from '../services/api-tokens/index.js';
import { seedUser } from '../testing/auth-helpers.js';
import { buildTestApp } from '../testing/build-app.js';
import { FakeGameDataSource } from '../testing/fake-game-data-source.js';
import { buildTables, buildTree } from '../testing/game-data-fixture.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';

const HEADER = /^Path of Exile 2 game data, patch 9\.1\.0\.3 \(passive tree 9\.1\.0\), loaded /;

describe.skipIf(SKIP_DB_TESTS)('the game-data MCP tools, through the SDK client against the built app', () => {
    let test: TestDatabase;
    let server: Awaited<ReturnType<typeof buildTestApp>>;
    let client: Client;

    async function ask(name: string, args: Record<string, unknown> = {}): Promise<{ text: string; isError: boolean }> {
        const result = await client.callTool({ name, arguments: args });
        const content = result.content as { type: string; text: string }[];

        return { text: content.map((part) => part.text).join('\n'), isError: result.isError === true };
    }

    beforeAll(async () => {
        test = await createTestDatabase();
        process.env.DATABASE_URL = test.url;
        server = await buildTestApp();
        await server.listen({ port: 0, host: '127.0.0.1' });

        const userId = await seedUser(test.db, { email: 'gamer@example.com' });
        const { secret } = await createApiToken(test.db, { userId, name: 'game data test', sessionIssuedAt: Math.floor(Date.now() / 1000) });
        const url = new URL(`http://127.0.0.1:${(server.server.address() as AddressInfo).port}/mcp`);

        client = new Client({ name: 'game-data-test', version: '1.0.0' });
        await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers: { authorization: 'Bearer ' + secret } } }));
    });

    afterAll(async () => {
        await client.close();
        await server.close();
        await test.close();
    });

    it('says plainly that no game data is loaded, before the first load', async () => {
        const answer = await ask('get_gem', { name: 'Dusk Cleaver' });

        expect(answer).toEqual({
            isError: true,
            text: 'No Path of Exile 2 game data is loaded on this PoeLens server yet, so this cannot be answered from game data.',
        });
    });

    describe('with a snapshot loaded', () => {
        beforeAll(async () => {
            const source = new FakeGameDataSource({
                patchVersion: '9.1.0.3',
                schemaCreatedAt: 1_765_400_000,
                treeVersion: '9.1.0',
                tables: buildTables(),
                tree: buildTree(),
            });

            expect((await runGameDataJob({ db: test.db, source })).status).toBe('loaded');
        });

        it('heads every answer with the patch and closes it with the source and the GGG notice', async () => {
            for (const [name, args] of [
                ['get_game_data_version', {}],
                ['search_game_data', { query: 'cleaver' }],
                ['get_gem', { name: 'Dusk Cleaver' }],
                ['find_gems', {}],
                ['get_gem_acquisition', { name: 'Dusk Cleaver' }],
                ['get_quest_rewards', {}],
                ['get_ascendancy', { name: 'Nightblade' }],
            ] as const) {
                const answer = await ask(name, args);

                expect(answer.isError, name).toBe(false);
                expect(answer.text, name).toMatch(HEADER);
                expect(
                    answer.text.endsWith(`Read from Path of Exile 2's game files (patch 9.1.0.3) and GGG's passive tree export. ${GGG_DISCLAIMER}`),
                    name,
                ).toBe(true);
            }
        });

        it('get_game_data_version gives the patch, the tree and the row counts', async () => {
            const { text } = await ask('get_game_data_version');

            expect(text).toContain('Patch 9.1.0.3, passive tree export 9.1.0, loaded ');
            expect(text).toContain('gems 325');
        });

        it('search_game_data forgives typos and spans gems, ascendancies, quests and areas', async () => {
            expect((await ask('search_game_data', { query: 'dusk cleavr' })).text).toContain('gem: Dusk Cleaver (skill gem, tier 3)');
            expect((await ask('search_game_data', { query: 'nightblade' })).text).toContain('ascendancy: Nightblade (Shadowy ascendancy)');
            expect((await ask('search_game_data', { query: 'vault test' })).text).toContain('quest: Vault Test (Act 3)');
            expect((await ask('search_game_data', { query: 'fixture vale 2-4' })).text).toContain('area: Fixture Vale 2-4 (Act 2, area level 14)');
        });

        it('get_gem gives tier, tags, weapon, attributes and the level table from the tier up', async () => {
            const { text } = await ask('get_gem', { name: 'dusk cleaver' });

            expect(text).toContain('Dusk Cleaver: skill gem, tier 3\nTags: Attack, AoE\nWeapon: Daggers\nAttribute split: Dex 60%, Int 40%');
            expect(text).toContain('Required character level by gem level: 3: 8, 4: 12, 5: 16,');
        });

        it('get_gem picks the tiered gem when an item-granted copy shares its name, and suggests names for a near miss', async () => {
            expect((await ask('get_gem', { name: 'Ember Banner' })).text).toContain('Ember Banner: spirit gem, tier 4');
            expect((await ask('get_gem', { name: 'Dusk' })).text).toContain('No gem is named exactly "Dusk". Did you mean: Dusk Cleaver?');
        });

        it('find_gems filters by weapon, tag, kind, tier and character level, lowest tier first', async () => {
            const daggers = await ask('find_gems', { weapon: 'dagger', tag: 'attack' });

            expect(daggers.text).toContain(
                '2 gems match.\nDusk Cleaver: skill, tier 3, usable from level 8 | Daggers | Attack, AoE\nEmber Banner: spirit, tier 4',
            );
            expect((await ask('find_gems', { kind: 'support' })).text).toContain('1 gem matches.\nKeen Edge I: support, tier 2');
            expect((await ask('find_gems', { tag: 'spell', max_level: 47 })).text).toContain('No gems match.');
            expect((await ask('find_gems', { tag: 'spell', max_level: 48 })).text).toContain('Umbral Rite: skill, tier 13, usable from level 48');
            expect((await ask('find_gems', { weapon: 'bow', max_tier: 1, limit: 2 })).text).toMatch(/\d+ gems match; the first 2:/);
        });

        it('get_gem_acquisition answers the worked example: earliest level, the uncut gem, the quests in order and the drop level', async () => {
            const { text } = await ask('get_gem_acquisition', { name: 'Umbral Rite' });

            expect(text).toContain('Umbral Rite: skill gem, tier 13.\nEarliest use: character level 48 (gem level 13 needs it).');
            expect(text).toContain('Made from: an Uncut Skill Gem of level 13 or higher. (Inferred:');
            expect(text).toContain(
                [
                    'Quest rewards that give one, in campaign order:',
                    '  - Act 4, Isle One (shared): Uncut Skill Gem, item level 50 → gem level 13 (inferred from the item level)',
                    '  - Act 4, Isle Two (shared): Uncut Skill Gem, item level 50 → gem level 13 (inferred from the item level)',
                    '  - Act 5, Last Test: Uncut Skill Gem, item level 60 → gem level 16 (inferred from the item level)',
                    '  Note: only one of the offers marked "shared" probably pays out: they share one reward-taken flag.',
                ].join('\n'),
            );
            expect(text).toContain(
                'Drops: Uncut Skill Gem (Level 13) has drop level 53, so it can drop from area level 53; the first campaign area at that level is Fixture Vale 6-3 (Act 6, area level 53).',
            );
            expect(text).toContain('Vendors: not in the game data');
        });

        it('get_gem_acquisition starts with the first quest for an early gem, and says when a gem has no tier', async () => {
            const early = await ask('get_gem_acquisition', { name: 'Dusk Cleaver' });

            expect(early.text).toContain('Earliest use: character level 8');
            expect(early.text).toContain(
                '  - Act 1, The Fixture Trail: Uncut Skill Gem, item level 16 → gem level 5 (inferred from the item level)\n  - Act 3, Vault Test',
            );
            expect(early.text).not.toContain('Fixture Road');

            await sql`UPDATE game_gems SET tier = 0 WHERE name = 'Keen Edge I'`.execute(test.db);
            expect((await ask('get_gem_acquisition', { name: 'Keen Edge I' })).text).toContain(
                'Keen Edge I has no tier: uncut gems do not offer it in this patch.',
            );
        });

        it('get_quest_rewards lists uncut gems by act, says which levels are inferred and that stat rewards are missing', async () => {
            const act1 = await ask('get_quest_rewards', { act: 1 });

            expect(act1.text).toContain(
                'Act 1, Fixture Road: Uncut Skill Gem (Level 1): gem level 1\nAct 1, The Fixture Trail: Uncut Skill Gem, item level 16 → gem level 5 (inferred from the item level)',
            );
            expect(act1.text).toContain('Stat rewards (resistances, life, passive points) are not in this data.');
            expect(act1.text).not.toContain('Fixture Ring');
            expect((await ask('get_quest_rewards', { act: 2 })).text).toContain(
                'Act 2, Sand Test: Uncut Support Gem, item level 10 (its gem level is not in the data)',
            );
            expect((await ask('get_quest_rewards', { act: 1, all: true })).text).toContain(
                'Act 1, Fixture Road: Uncut Skill Gem (Level 1): gem level 1 or Fixture Ring [Shadowy only]',
            );
        });

        it('get_ascendancy lists the start, the notables and the rest, and names the known ones for a miss', async () => {
            const { text } = await ask('get_ascendancy', { name: 'nightblade' });

            expect(text).toContain(
                'Nightblade (Shadowy): 10 nodes\n- Nightblade (start): no stats\n- Dark Bargain (notable): Poisons last 1% longer; Grants Skill: Fixture Mark',
            );

            const miss = await ask('get_ascendancy', { name: 'Ninja' });

            expect(miss.text).toContain('No ascendancy is named "Ninja". Known: Nightblade (Shadowy), Shadowy Path 2 (Shadowy)');
        });
    });
});
