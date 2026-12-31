import { type Kysely, sql } from 'kysely';

/**
 * Repairs item pictures stored with two hosts (`https://web.poecdn.comhttps://assets.poe.ninja/...`), written while the
 * parser put GGG's host in front of addresses that were already absolute. The collector only rewrites an item when its
 * category's response changes and still lists it, so the rest would stay broken without this.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
    await sql`
        UPDATE items
        SET icon = substr(icon, length('https://web.poecdn.com') + 1)
        WHERE icon LIKE 'https://web.poecdn.comhttps://%'
    `.execute(db);
}

/** Nothing to undo: the old values were broken addresses, and the repaired ones work with any version of the app. */
export async function down(): Promise<void> {}
