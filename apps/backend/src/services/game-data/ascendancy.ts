import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';

export interface AscendancyNodeRow {
    name: string;
    stats: string[];
    is_notable: boolean;
    is_start: boolean;
}

export type AscendancyLookup = { kind: 'found'; ascendancy: string; className: string; nodes: AscendancyNodeRow[] } | { kind: 'unresolved'; known: string[] };

/** An ascendancy's nodes (start first, then notables, then the rest, by name), or every known ascendancy when the name is not one. */
export async function getAscendancy(db: Kysely<Database>, snapshotId: number, name: string): Promise<AscendancyLookup> {
    const rows = await db
        .selectFrom('game_ascendancy_nodes')
        .select(['ascendancy', 'class', 'name', 'stats', 'is_notable', 'is_start'])
        .where('snapshot_id', '=', snapshotId)
        .where((eb) => eb(eb.fn('lower', ['ascendancy']), '=', name.trim().toLowerCase()))
        .orderBy('is_start', 'desc')
        .orderBy('is_notable', 'desc')
        .orderBy('name')
        .execute();
    const first = rows[0];

    if (first) return { kind: 'found', ascendancy: first.ascendancy, className: first.class, nodes: rows };

    const known = await db
        .selectFrom('game_ascendancy_nodes')
        .select(['ascendancy', 'class'])
        .distinct()
        .where('snapshot_id', '=', snapshotId)
        .orderBy('class')
        .orderBy('ascendancy')
        .execute();

    return { kind: 'unresolved', known: known.map((row) => `${row.ascendancy} (${row.class})`) };
}
