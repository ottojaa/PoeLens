import type { Game } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';

export interface GameDataVersion {
    snapshotId: number;
    game: Game;
    patchVersion: string;
    treeVersion: string;
    loadedAt: Date;
    /** Rows per table, as stored with the snapshot. */
    counts: Record<string, number>;
    /** What looked off during the load without stopping it. */
    warnings: string[];
}

function toStored(value: unknown): { counts: Record<string, number>; warnings: string[] } {
    const stored = (value ?? {}) as { counts?: Record<string, number>; warnings?: string[] };

    return { counts: stored.counts ?? {}, warnings: stored.warnings ?? [] };
}

/** The current snapshot of a game's data, or null before the first load. */
export async function getGameDataVersion(db: Kysely<Database>, game: Game): Promise<GameDataVersion | null> {
    const row = await db
        .selectFrom('game_data_snapshots')
        .select(['id', 'patch_version', 'tree_version', 'loaded_at', 'counts'])
        .where('game', '=', game)
        .where('is_current', '=', true)
        .executeTakeFirst();

    if (!row) return null;

    return { snapshotId: row.id, game, patchVersion: row.patch_version, treeVersion: row.tree_version, loadedAt: row.loaded_at, ...toStored(row.counts) };
}
