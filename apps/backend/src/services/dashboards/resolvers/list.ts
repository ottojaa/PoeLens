import { toScopeCategories, type PriceRow } from '@poelens/shared';
import { toAutoRow } from '../../prices/display-unit.js';
import { loadCategories } from '../../categories/index.js';
import { getRankedList } from '../../prices/index.js';
import { answerOnce } from './answer-once.js';
import { toRankUnit } from './rank-unit.js';
import type { Resolver } from './types.js';

/**
 * List blocks: the scope's latest prices, filtered and ranked. They are ranked in one fixed unit (a change in exalted and
 * a change in divine do not compare); under Auto each row's price is then shown in the unit it reads best in, with its
 * change still the one it was ranked by.
 */
export const resolveLists: Resolver<'list'> = async (db, context, entries) => {
    const categories = await loadCategories(db, context.game);

    return answerOnce(entries, context.log, async ({ block, unit }) => {
        const rankUnit = toRankUnit(context.game, unit);
        const { scope, id: _id, type: _type, ...settings } = block;
        const ranked = await getRankedList(db, {
            ...settings,
            game: context.game,
            league: context.league,
            categories: toScopeCategories(categories, scope),
            unit: rankUnit,
        });
        const show = (rows: PriceRow[]): PriceRow[] => (unit === 'auto' ? rows.map((row) => toAutoRow(row, context.game)) : rows);

        return { type: 'list', unit: rankUnit, rows: show(ranked.rows), fallers: show(ranked.fallers), total: ranked.total };
    });
};
