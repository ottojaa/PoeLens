import type { BlockData, PriceDataBlock, PriceEntry, UnitChoice } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../../db/schema.js';
import { getItemRows } from '../../prices/index.js';
import { loadItemRefs } from '../../prices/item-refs.js';
import { getPairs, type PairRate } from '../../prices/pairs.js';
import { groupBy } from '../group-by.js';
import { answerOnce } from './answer-once.js';
import { fetchPriceChart } from './price-chart.js';
import type { Resolver, ResolverContext, ResolverEntry } from './types.js';

type PriceEntryOf = ResolverEntry<PriceDataBlock>;

/** Each item in the panel's unit, with its last week: one price query per unit. Low-confidence prices are kept (flagged), since the user picked the item. */
async function answerItems(db: Kysely<Database>, context: ResolverContext, entries: readonly PriceEntryOf[]): Promise<Map<string, BlockData>> {
    const refs = await loadItemRefs(
        db,
        context.game,
        entries.flatMap((entry) => entry.block.items),
    );
    const answers = new Map<string, BlockData>();
    const byUnit = groupBy(entries, (entry) => entry.unit);

    await Promise.all(
        [...byUnit].map(async ([unit, group]: [UnitChoice, PriceEntryOf[]]) => {
            const itemIds = [...new Set(group.flatMap((entry) => entry.block.items))];
            const { rows } = await getItemRows(db, { ...context, unit, itemIds, includeLowConfidence: true, sparkline: true });
            const rowByItem = new Map(rows.map((row) => [row.item.id, row]));

            for (const { block } of group) {
                const toEntry = (id: number): PriceEntry | null => {
                    const item = refs.get(id);

                    return item ? { kind: 'item', item, row: rowByItem.get(id) ?? null } : null;
                };

                answers.set(block.id, { type: 'price', entries: block.items.map(toEntry) });
            }
        }),
    );

    return answers;
}

/** Each item priced in the block's quote, read in divine whatever unit the panel is in. */
async function answerPairs(db: Kysely<Database>, context: ResolverContext, entries: readonly PriceEntryOf[]): Promise<Map<string, BlockData>> {
    const pairs = entries.flatMap(({ block }) => block.items.map((a) => ({ a, b: block.quote ?? 0 })));
    const rates = await getPairs(db, { ...context, pairs });
    const find = (a: number, b: number): PairRate | undefined => rates.find((rate) => rate.a.id === a && rate.b.id === b);
    const answers = new Map<string, BlockData>();

    for (const { block } of entries) {
        const toEntry = (a: number): PriceEntry | null => {
            const rate = find(a, block.quote ?? 0);

            return rate ? { kind: 'pair', ...rate } : null;
        };

        answers.set(block.id, { type: 'price', entries: block.items.map(toEntry) });
    }

    return answers;
}

/** One chart per item. Blocks with the same items, quote, range and unit share one answer. */
function answerCharts(db: Kysely<Database>, context: ResolverContext, entries: readonly PriceEntryOf[]): Promise<Map<string, BlockData | null>> {
    return answerOnce(entries, context.log, async ({ block, unit }) => {
        const range = block.chart ?? '7d';
        const charts = await Promise.all(block.items.map((item) => fetchPriceChart(db, context, { item, quote: block.quote, range, unit })));

        return { type: 'price', entries: charts };
    });
}

/**
 * Price blocks: rows and cards share one answer (the items in the panel's unit, or priced in the block's quote); charts
 * get one history per item. Items the catalog no longer has answer null in their place.
 */
export const resolvePrices: Resolver<'price'> = async (db, context, entries) => {
    const charts = entries.filter((entry) => entry.block.chart !== null);
    const pairs = entries.filter((entry) => entry.block.chart === null && entry.block.quote !== null);
    const items = entries.filter((entry) => entry.block.chart === null && entry.block.quote === null);
    const answered = await Promise.all([
        items.length ? answerItems(db, context, items) : new Map<string, BlockData>(),
        pairs.length ? answerPairs(db, context, pairs) : new Map<string, BlockData>(),
        charts.length ? answerCharts(db, context, charts) : new Map<string, BlockData | null>(),
    ]);

    return new Map(answered.flatMap((answers) => [...answers]));
};
