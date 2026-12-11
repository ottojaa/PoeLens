import {
    DashboardChangedError,
    MAX_BLOCKS,
    MAX_PANELS,
    NotFoundError,
    ValidationError,
    type Block,
    type DataBlock,
    type ListBlockData,
    type ListDataBlock,
    type Panel,
} from '@poelens/shared';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runCycle } from '../../collector/runtime.js';
import { createPoeNinjaPoe2Adapter } from '../../collector/sources/poe-ninja/poe2.js';
import { createPgCollectorStore } from '../../collector/store-pg.js';
import { seedUser } from '../../testing/auth-helpers.js';
import { FakeNinja } from '../../testing/fake-ninja.js';
import { insertEarlierPrice, insertEarlierRaw, loadItemId, T } from '../../testing/seed-history.js';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../../testing/test-database.js';
import { getTable } from '../prices/index.js';
import { appendBlock, getDashboardData, listDashboards, saveDashboard } from './index.js';
import { toStarterId } from './starter-id.js';

const note = (id: string): Block => ({ id, v: 1, type: 'text', markdown: id });

function panel(id: string, blocks: Panel['blocks'], rect: Partial<Panel> = {}): Panel {
    return { id, title: id, x: 0, y: 0, w: 4, h: 6, hideOnPhone: false, unit: null, blocks, ...rect };
}

describe.skipIf(SKIP_DB_TESTS)('the data blocks and append against PostgreSQL', () => {
    let test: TestDatabase;
    let userId: string;
    let earlier: number;
    const ids: Record<string, number> = {};

    beforeAll(async () => {
        test = await createTestDatabase();
    });

    afterAll(async () => {
        await test.close();
    });

    beforeEach(async () => {
        await sql`TRUNCATE prices, item_keys, items, raw_responses, collector_runs, leagues, dashboards, users RESTART IDENTITY CASCADE`.execute(test.db);
        await runCycle({
            adapter: createPoeNinjaPoe2Adapter({ leagues: ['Forbidden Rites'] }),
            store: createPgCollectorStore(test.db),
            fetcher: new FakeNinja(),
            now: () => new Date(T),
        });
        earlier = await insertEarlierRaw(test.db);

        for (const name of ['Divine Orb', 'Exalted Orb', 'Chaos Orb', 'Orb of Annulment']) ids[name] = await loadItemId(test.db, name);

        userId = await seedUser(test.db, { email: 'alice@example.com' });
    });

    const data = (blocks: DataBlock[], unit: 'auto' | 'divine' | 'exalted' | null = null) =>
        getDashboardData(test.db, { game: 'poe2', league: 'current', panels: [{ unit, blocks }] }, undefined, new Date(T + 5 * 60_000));
    const stored = () => test.db.selectFrom('dashboards').selectAll().where('user_id', '=', userId).orderBy('position').execute();

    describe('list', () => {
        const base: ListDataBlock = {
            id: 'l',
            type: 'list',
            scope: { categories: ['Currency'] },
            rank: 'price',
            window: '24h',
            minListings: 0,
            minValue: 0,
            minValueUnit: 'divine',
            minChangePct: 0,
            limit: 5,
        };
        const list = async (block: Partial<ListDataBlock>, unit: 'auto' | 'divine' | 'exalted' | null = null) =>
            (await data([{ ...base, ...block }], unit)).blocks['l'] as ListBlockData;
        const names = (rows: ListBlockData['rows']) => rows.map((row) => row.item.name);

        beforeEach(async () => {
            await insertEarlierPrice(test.db, earlier, ids['Divine Orb']!, 24, { divineFactor: 1.5 });
            await insertEarlierPrice(test.db, earlier, ids['Exalted Orb']!, 24, { divineFactor: 0.8 });
        });

        it('ranks by value, filtered by liquidity, and says how many passed', async () => {
            const table = await getTable(test.db, {
                game: 'poe2',
                league: 'current',
                category: 'Currency',
                unit: 'divine',
                includeLowConfidence: false,
                sparkline: false,
            });
            const expected = table.rows
                .filter((row) => (row.liquidity?.value ?? 0) >= 50)
                .sort((a, b) => b.prices.divine - a.prices.divine || a.item.name.localeCompare(b.item.name));
            const answered = await list({ minListings: 50 }, 'divine');

            expect(expected.length).toBeGreaterThan(5);
            expect(names(answered.rows)).toEqual(names(expected.slice(0, 5)));
            expect(answered).toMatchObject({ unit: 'divine', total: expected.length, fallers: [] });
        });

        it('keeps only items worth at least the floor, in the unit the floor is in', async () => {
            const answered = await list({ minValue: 100, minValueUnit: 'exalted', limit: 50 }, 'divine');

            expect(answered.rows.length).toBeGreaterThan(0);
            expect(answered.rows.every((row) => row.prices.exalted >= 100)).toBe(true);
            expect(answered.total).toBe(answered.rows.length);
        });

        it('ranks risers, fallers, or both side by side over the window', async () => {
            expect(names((await list({ rank: 'risers' }, 'divine')).rows)).toEqual(['Divine Orb']);
            expect(names((await list({ rank: 'fallers' }, 'divine')).rows)).toEqual(['Exalted Orb']);

            const both = await list({ rank: 'risers_and_fallers' }, 'divine');

            expect([names(both.rows), names(both.fallers), both.total]).toEqual([['Divine Orb'], ['Exalted Orb'], 2]);
        });

        it('leaves out moves smaller than the threshold, and moves outside the window', async () => {
            const strong = await list({ rank: 'risers_and_fallers', minChangePct: 30 }, 'divine');
            const hour = await list({ rank: 'risers_and_fallers', window: '1h' }, 'divine');

            expect([names(strong.rows), names(strong.fallers)]).toEqual([['Divine Orb'], []]);
            expect([hour.rows, hour.fallers]).toEqual([[], []]);
        });

        it('ranks under Auto in the default unit but shows each row in the unit it reads best in', async () => {
            const answered = await list({ rank: 'risers' }, 'auto');

            expect(answered.unit).toBe('exalted');
            expect(answered.rows[0]).toMatchObject({ item: { name: 'Divine Orb' }, unit: 'divine', change: { h24: 50 } });
        });

        it('never lists a low-confidence price', async () => {
            await sql`UPDATE prices SET low_confidence = true WHERE item_id = ${ids['Divine Orb']!}`.execute(test.db);

            expect(names((await list({ limit: 50 })).rows)).not.toContain('Divine Orb');
        });

        it('prices each panel in its own unit, even for two identical lists', async () => {
            const answered = await getDashboardData(test.db, {
                game: 'poe2',
                league: 'current',
                panels: [
                    { unit: 'divine', blocks: [{ ...base, id: 'a', limit: 1 }] },
                    { unit: 'chaos', blocks: [{ ...base, id: 'b', limit: 1 }] },
                ],
            });

            expect((answered.blocks['a'] as ListBlockData).rows[0]).toMatchObject({ unit: 'divine' });
            expect((answered.blocks['b'] as ListBlockData).rows[0]).toMatchObject({ unit: 'chaos' });
        });
    });

    describe('price charts', () => {
        it('draws an item in the panel unit, and a pair as one divided by the other', async () => {
            await insertEarlierPrice(test.db, earlier, ids['Divine Orb']!, 2, { divineFactor: 2 });
            await insertEarlierPrice(test.db, earlier, ids['Exalted Orb']!, 2, { divineFactor: 4 });

            const answered = await data(
                [
                    { id: 'c', type: 'price', items: [ids['Divine Orb']!], quote: null, chart: '24h' },
                    { id: 'p', type: 'price', items: [ids['Divine Orb']!], quote: ids['Exalted Orb']!, chart: '24h' },
                ],
                'exalted',
            );
            const single = answered.blocks['c']?.type === 'price' ? answered.blocks['c'].entries[0] : null;
            const pair = answered.blocks['p']?.type === 'price' ? answered.blocks['p'].entries[0] : null;

            expect(single).toMatchObject({ kind: 'chart', unit: 'exalted', quote: null, item: { name: 'Divine Orb' } });
            expect(pair).toMatchObject({ kind: 'chart', unit: null, quote: { name: 'Exalted Orb' } });
            expect(pair?.kind === 'chart' ? pair.points.length : 0).toBe(2);
        });

        it('draws one chart per item, and answers an item the catalog no longer has as null in its place', async () => {
            const answered = await data([{ id: 'two', type: 'price', items: [ids['Divine Orb']!, 2_000_000], quote: null, chart: '7d' }]);

            expect(answered.blocks['two']).toMatchObject({ type: 'price', entries: [{ kind: 'chart', item: { name: 'Divine Orb' } }, null] });
        });

        it('starts a league range when the league was first seen, leaving out older prices a 7-day range shows', async () => {
            // The league is first seen at the fixture cycle's time, so a price 30 hours older predates it.
            await insertEarlierPrice(test.db, earlier, ids['Divine Orb']!, 30, { divineFactor: 2 });

            const answered = await data([
                { id: 'week', type: 'price', items: [ids['Divine Orb']!], quote: null, chart: '7d' },
                { id: 'league', type: 'price', items: [ids['Divine Orb']!], quote: null, chart: 'league' },
            ]);

            const toTimes = (id: string) => {
                const entry = answered.blocks[id]?.type === 'price' ? answered.blocks[id].entries[0] : null;

                return entry?.kind === 'chart' ? entry.points.map((point) => Date.parse(point.time)) : [];
            };

            // League points are daily, so the first one is stamped at the start of the day the league was first seen.
            const firstDay = new Date(T).setUTCHours(0, 0, 0, 0);

            expect(Math.min(...toTimes('week'))).toBeLessThan(firstDay);
            expect(toTimes('league')).toEqual([firstDay]);
        });
    });

    describe('appending a block', () => {
        const list: Block = {
            id: 'client',
            v: 1,
            type: 'list',
            scope: { categories: ['Currency'] },
            rank: 'price',
            window: '24h',
            minListings: 0,
            minValue: 0,
            minValueUnit: 'divine',
            minChangePct: 0,
            limit: 10,
        };

        it('puts it in a new panel on the starter, stores the starter and bumps the revision', async () => {
            const id = toStarterId(userId, 'poe2');
            const added = await appendBlock(test.db, userId, id, { block: list, title: 'Currency' });
            const [row] = await stored();

            expect(added.revision).toBe(1);
            expect(added.blockId).not.toBe('client');
            expect(row).toMatchObject({ id, revision: 1 });

            const dashboard = (await listDashboards(test.db, userId, 'poe2')).dashboards[0]!;
            const created = dashboard.panels.find((candidate) => candidate.id === added.panelId);

            expect(dashboard.revision).toBe(1);
            expect(created).toMatchObject({ title: 'Currency', x: 0, unit: null });
            expect(created?.blocks).toEqual([{ ...list, id: added.blockId }]);
            expect(dashboard.panels.length).toBeGreaterThan(1);
            expect(created!.y).toBeGreaterThanOrEqual(Math.max(...dashboard.panels.filter((other) => other !== created).map((other) => other.y + other.h)));
        });

        it('adds to an existing panel, last, and keeps every other block as it was', async () => {
            const id = toStarterId(userId, 'poe2');
            const saved = await saveDashboard(test.db, userId, id, {
                revision: 0,
                name: 'Trading',
                panels: [panel('a', [note('n1')]), panel('b', [note('n2')], { x: 4 })],
            });
            const added = await appendBlock(test.db, userId, id, { block: list, panelId: 'b' });
            const after = (await listDashboards(test.db, userId, 'poe2')).dashboards[0]!;

            expect(added).toMatchObject({ panelId: 'b', revision: saved.revision + 1 });
            expect(after.panels.find((candidate) => candidate.id === 'b')?.blocks.map((block) => block.id)).toEqual(['n2', added.blockId]);
            expect(after.panels.find((candidate) => candidate.id === 'a')?.blocks).toEqual([note('n1')]);
        });

        it('makes an editor on the old revision learn of it: its save is a 409 carrying the dashboard with the block', async () => {
            const id = toStarterId(userId, 'poe2');
            const saved = await saveDashboard(test.db, userId, id, { revision: 0, name: 'Trading', panels: [panel('a', [note('n1')])] });

            await appendBlock(test.db, userId, id, { block: list, panelId: 'a' });

            const stale = saveDashboard(test.db, userId, id, { revision: saved.revision, name: 'Trading', panels: [panel('a', [note('n1'), note('n3')])] });

            await expect(stale).rejects.toBeInstanceOf(DashboardChangedError);
            await expect(stale).rejects.toMatchObject({ statusCode: 409, details: { current: { revision: saved.revision + 1 } } });
        });

        it('gives two appends of the same block different ids, and two revisions', async () => {
            const id = toStarterId(userId, 'poe2');
            const first = await appendBlock(test.db, userId, id, { block: list });
            const second = await appendBlock(test.db, userId, id, { block: list });

            expect(second.revision).toBe(first.revision + 1);
            expect(second.blockId).not.toBe(first.blockId);
            expect(second.panelId).not.toBe(first.panelId);
        });

        it("refuses an unknown panel, a full panel, a full dashboard, other categories, other items and someone else's dashboard", async () => {
            const id = toStarterId(userId, 'poe2');
            const full = Array.from({ length: MAX_BLOCKS }, (_, index) => note('f' + index));
            const crowded = Array.from({ length: MAX_PANELS }, (_, index) =>
                panel('p' + index, [], { x: (index % 3) * 4, y: Math.floor(index / 3) * 2, w: 4, h: 2 }),
            );

            await saveDashboard(test.db, userId, id, { revision: 0, name: 'Trading', panels: [panel('full', full)] });
            await expect(appendBlock(test.db, userId, id, { block: list, panelId: 'nope' })).rejects.toBeInstanceOf(NotFoundError);
            await expect(appendBlock(test.db, userId, id, { block: list, panelId: 'full' })).rejects.toBeInstanceOf(ValidationError);
            await expect(appendBlock(test.db, userId, id, { block: { ...list, scope: { categories: ['Nothing'] } } })).rejects.toMatchObject({
                details: { categories: ['Nothing'] },
            });
            await expect(
                appendBlock(test.db, userId, id, { block: { id: 'c', v: 1, type: 'price', items: [2_000_000], quote: null, display: 'chart', range: '7d' } }),
            ).rejects.toMatchObject({
                details: { itemIds: [2_000_000] },
            });
            await saveDashboard(test.db, userId, id, { revision: 1, name: 'Trading', panels: crowded });
            await expect(appendBlock(test.db, userId, id, { block: list })).rejects.toBeInstanceOf(ValidationError);

            const other = await seedUser(test.db, { email: 'bob@example.com' });

            await expect(appendBlock(test.db, other, id, { block: list })).rejects.toBeInstanceOf(NotFoundError);
            expect((await stored())[0]?.revision).toBe(2);
        });

        it('keeps every append when many arrive at once', async () => {
            const id = toStarterId(userId, 'poe2');
            const results = await Promise.all(Array.from({ length: 6 }, () => appendBlock(test.db, userId, id, { block: list })));
            const after = (await listDashboards(test.db, userId, 'poe2')).dashboards[0]!;

            expect(results.map((result) => result.revision).sort()).toEqual([1, 2, 3, 4, 5, 6]);
            expect(results.every((result) => after.panels.some((candidate) => candidate.id === result.panelId))).toBe(true);
        });
    });
});
