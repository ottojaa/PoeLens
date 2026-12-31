import { ValidationError, findUnknownCategories, type Category, type Game, type Panel } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import { loadCategories } from '../categories/index.js';

/** The ids of items the blocks point at: each Price block's items and its quote. */
function toItemIds(panels: readonly Pick<Panel, 'blocks'>[]): Set<number> {
    const ids = new Set<number>();

    for (const block of panels.flatMap((panel) => panel.blocks)) {
        if (block.type !== 'price') continue;

        block.items.forEach((id) => ids.add(id));

        if (block.quote !== null) ids.add(block.quote);
    }

    return ids;
}

/** The category ids blocks name that are not tracked: those a List's scope names. */
function findUnknownCategoryIds(categories: readonly Category[], panels: readonly Pick<Panel, 'blocks'>[]): string[] {
    const unknown = panels.flatMap((panel) => panel.blocks).flatMap((block) => (block.type === 'list' ? findUnknownCategories(categories, block.scope) : []));

    return [...new Set(unknown)];
}

/** Refuses blocks that point at items or categories the game does not have. */
export async function assertPanelsKnown(db: Kysely<Database>, game: Game, panels: readonly Pick<Panel, 'blocks'>[]): Promise<void> {
    const wanted = [...toItemIds(panels)];
    const known = wanted.length ? await db.selectFrom('items').select('id').where('game', '=', game).where('id', 'in', wanted).execute() : [];
    const knownIds = new Set(known.map((item) => item.id));
    const unknownItems = wanted.filter((id) => !knownIds.has(id));

    if (unknownItems.length) throw new ValidationError('Unknown items for this game', { itemIds: unknownItems });

    const unknownCategories = findUnknownCategoryIds(await loadCategories(db, game), panels);

    if (unknownCategories.length) throw new ValidationError('Unknown categories for this game', { categories: unknownCategories });
}
