import { type Kysely, sql } from 'kysely';

/**
 * GGG's picture of each item in its trade data, by lower-cased item name. Also clears the item pictures on poe.ninja's own
 * host, which refuses to be shown on other sites; the collector fills them in from this table once it has read the trade data.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
    await sql`
        CREATE TABLE IF NOT EXISTS item_pictures (
            game text NOT NULL,
            name text NOT NULL,
            url text NOT NULL,
            PRIMARY KEY (game, name)
        )
    `.execute(db);
    await sql`UPDATE items SET icon = NULL WHERE icon LIKE 'https://assets.poe.ninja/%'`.execute(db);
}

/** The cleared addresses are not restored: they never loaded. */
export async function down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP TABLE IF EXISTS item_pictures`.execute(db);
}
