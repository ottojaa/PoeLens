import { sql, type Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import { escapeLike } from './gems.js';

export type GameDataMatchKind = 'gem' | 'ascendancy' | 'ascendancy node' | 'quest' | 'area';

export interface GameDataMatch {
    kind: GameDataMatchKind;
    name: string;
    /** A short line saying what the match is: "skill gem, tier 3", "Assassin (Shadow)", "Act 1, level 7". */
    detail: string;
    score: number;
}

/** Same threshold as item search: the default 0.6 rejects ordinary typos. */
const WORD_SIMILARITY_THRESHOLD = 0.4;

/**
 * Names across gems, ascendancies and their nodes, quests and areas that match the text: a trigram word match (forgives
 * typos) or a substring, best first. `UNION` drops repeats (an ascendancy has a row per node). The tables hold a few
 * thousand rows per snapshot, so this needs no index.
 */
export async function searchGameData(db: Kysely<Database>, snapshotId: number, text: string, limit: number): Promise<GameDataMatch[]> {
    const pattern = '%' + escapeLike(text) + '%';
    const { rows } = await db.transaction().execute(async (trx) => {
        await sql`SELECT set_config('pg_trgm.word_similarity_threshold', ${String(WORD_SIMILARITY_THRESHOLD)}, true)`.execute(trx);

        return sql<GameDataMatch>`
            WITH names AS (
                SELECT 'gem' AS kind, name, kind || ' gem, ' || CASE WHEN tier > 0 THEN 'tier ' || tier ELSE 'no tier' END AS detail
                  FROM game_gems WHERE snapshot_id = ${snapshotId}
                UNION
                SELECT 'ascendancy', ascendancy, class || ' ascendancy' FROM game_ascendancy_nodes WHERE snapshot_id = ${snapshotId}
                UNION
                SELECT 'ascendancy node', name, ascendancy || ' (' || class || ')' || CASE WHEN is_notable THEN ', notable' ELSE '' END
                  FROM game_ascendancy_nodes WHERE snapshot_id = ${snapshotId} AND NOT is_start
                UNION
                SELECT 'quest', quest, 'Act ' || act FROM game_quest_rewards WHERE snapshot_id = ${snapshotId}
                UNION
                SELECT 'area', name, 'Act ' || act || ', area level ' || area_level || CASE WHEN is_town THEN ', town' ELSE '' END
                  FROM game_areas WHERE snapshot_id = ${snapshotId}
            )
            SELECT kind, name, detail, strict_word_similarity(${text}, name) AS score
              FROM names
             WHERE ${text} <% name OR name ILIKE ${pattern}
             ORDER BY score DESC, length(name), name
             LIMIT ${limit}`.execute(trx);
    });

    return rows.map((row) => ({ ...row, score: Math.round(Number(row.score) * 100) / 100 }));
}
