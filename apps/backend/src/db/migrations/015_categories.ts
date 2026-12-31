import { type Kysely, sql } from 'kysely';

/**
 * The price categories the collector requests and the API serves. The built-in ones are written after the migrations run
 * (`syncBuiltInCategories`), on every deploy, so that a release can change them; the collector adds those it discovers.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
    await sql`
        CREATE TABLE IF NOT EXISTS categories (
            game text NOT NULL,
            id text NOT NULL,
            label text NOT NULL,
            endpoint text NOT NULL CHECK (endpoint IN ('exchange', 'stash')),
            nav_group text NOT NULL CHECK (nav_group IN ('economy', 'uniques')),
            position integer,
            first_seen timestamptz NOT NULL,
            PRIMARY KEY (game, id)
        )
    `.execute(db);
}

/** Loses the discovered categories; their prices stay, and the next discovery finds them again. */
export async function down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP TABLE IF EXISTS categories`.execute(db);
}
