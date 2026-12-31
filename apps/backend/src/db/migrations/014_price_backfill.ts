import { type Kysely, sql } from 'kysely';

/**
 * What the price backfill needs: the hours it has to fill, each with how it went (so a restart resumes where it stopped),
 * and the game's item ids by name, since GGG's exchange history names items by id. The ids belong to a game-data
 * snapshot and go with it.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
    await sql`
        CREATE TABLE IF NOT EXISTS price_backfill_hours (
            game text NOT NULL,
            league text NOT NULL,
            category text NOT NULL,
            hour timestamptz NOT NULL,
            status text NOT NULL DEFAULT 'pending',
            price_rows integer NOT NULL DEFAULT 0,
            updated_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (game, league, category, hour)
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_base_items (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            metadata_id text NOT NULL,
            name text NOT NULL,
            PRIMARY KEY (snapshot_id, metadata_id)
        )
    `.execute(db);
}

/** Prices already backfilled stay: they are ordinary rows of `prices` with their own `source`. */
export async function down(db: Kysely<unknown>): Promise<void> {
    await sql`DROP TABLE IF EXISTS game_base_items`.execute(db);
    await sql`DROP TABLE IF EXISTS price_backfill_hours`.execute(db);
}
