import { BUILT_IN_CATEGORIES, GAMES, type Category, type Game } from '@poelens/shared';
import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';

/** The categories tracked for a game: the built-in ones in their own order, then the discovered ones, oldest first. */
export async function loadCategories(db: Kysely<Database>, game: Game): Promise<Category[]> {
    return db
        .selectFrom('categories')
        .select(['id', 'label', 'endpoint', 'nav_group as group'])
        .where('game', '=', game)
        .orderBy(sql`position ASC NULLS LAST`)
        .orderBy('first_seen')
        .orderBy('id')
        .execute();
}

/** Starts tracking discovered categories. One that is tracked already is left as it is. */
export async function addCategories(db: Kysely<Database>, game: Game, categories: readonly Category[], firstSeen: Date): Promise<void> {
    if (!categories.length) return;

    await db
        .insertInto('categories')
        .values(categories.map(({ group, ...category }) => ({ ...category, game, nav_group: group, position: null, first_seen: firstSeen })))
        .onConflict((conflict) => conflict.columns(['game', 'id']).doNothing())
        .execute();
}

/**
 * Writes the built-in categories with this release's labels, groups and order. Run after the migrations, so it happens
 * once per deploy and is safe to repeat. A discovered category that a release makes built-in takes the release's values
 * and keeps the date it was first seen; nothing is ever removed.
 */
export async function syncBuiltInCategories(db: Kysely<Database>, now = new Date()): Promise<void> {
    const rows = GAMES.flatMap((game) =>
        BUILT_IN_CATEGORIES[game].map(({ group, ...category }, position) => ({ ...category, game, nav_group: group, position, first_seen: now })),
    );

    await db
        .insertInto('categories')
        .values(rows)
        .onConflict((conflict) =>
            conflict.columns(['game', 'id']).doUpdateSet((eb) => ({
                label: eb.ref('excluded.label'),
                endpoint: eb.ref('excluded.endpoint'),
                nav_group: eb.ref('excluded.nav_group'),
                position: eb.ref('excluded.position'),
            })),
        )
        .execute();
}
