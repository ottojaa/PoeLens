import { sql, type Kysely, type Selectable } from 'kysely';
import type { Database, GameGemsTable, GemKind } from '../../db/schema.js';

export type GemRow = Omit<Selectable<GameGemsTable>, 'snapshot_id'>;

export interface GemLevel {
    gemLevel: number;
    requiredLevel: number;
}

/** Characters that mean something to LIKE, escaped so a filter for "100%" is a filter for those characters. */
export function escapeLike(text: string): string {
    return text.replace(/[\\%_]/g, (char) => '\\' + char);
}

const GEM_COLUMNS = [
    'metadata_id',
    'name',
    'kind',
    'tier',
    'progression',
    'tags',
    'weapon_requirement',
    'weapon_classes',
    'str_pct',
    'dex_pct',
    'int_pct',
    'description',
    'support_text',
] as const;

export type GemLookup = { kind: 'found'; gem: GemRow } | { kind: 'unresolved'; candidates: string[] };

/**
 * A gem by its exact name (any case), or the closest names when there is none. A name can belong to several base items
 * (a support gem and the skill it triggers, an item-granted copy); at most one of them has a tier, and that is the one
 * a player engraves, so it wins.
 */
export async function findGemByName(db: Kysely<Database>, snapshotId: number, name: string): Promise<GemLookup> {
    const exact = await db
        .selectFrom('game_gems')
        .select(GEM_COLUMNS)
        .where('snapshot_id', '=', snapshotId)
        .where((eb) => eb(eb.fn('lower', ['name']), '=', name.trim().toLowerCase()))
        .orderBy('tier', 'desc')
        .orderBy('metadata_id')
        .executeTakeFirst();

    if (exact) return { kind: 'found', gem: exact };

    const { rows } = await sql<{ name: string }>`
        SELECT name FROM game_gems
         WHERE snapshot_id = ${snapshotId} AND (word_similarity(${name}, name) > 0.3 OR name ILIKE ${'%' + escapeLike(name) + '%'})
         ORDER BY word_similarity(${name}, name) DESC, length(name), name
         LIMIT 5`.execute(db);

    return { kind: 'unresolved', candidates: rows.map((row) => row.name) };
}

/** The required character level for every gem level of a progression. */
export async function getGemLevels(db: Kysely<Database>, snapshotId: number, progression: string): Promise<GemLevel[]> {
    const rows = await db
        .selectFrom('game_gem_level_requirements')
        .select(['gem_level', 'required_level'])
        .where('snapshot_id', '=', snapshotId)
        .where('progression', '=', progression)
        .orderBy('gem_level')
        .execute();

    return rows.map((row) => ({ gemLevel: row.gem_level, requiredLevel: row.required_level }));
}

export interface GemFilters {
    /** Part of a weapon class name, e.g. "dagger" matches "Daggers". */
    weapon?: string;
    tag?: string;
    kind?: GemKind;
    maxTier?: number;
    /** Only gems a character of this level can use at the gem's own tier. */
    maxLevel?: number;
    limit: number;
}

export interface FoundGem extends GemRow {
    /** The character level the gem needs at a gem level equal to its tier; null without a tier. */
    required_level: number | null;
}

/** Gems matching every filter given, lowest tier first. Gems without a tier (not offered by uncut gems) are left out. */
export async function findGems(db: Kysely<Database>, snapshotId: number, filters: GemFilters): Promise<{ gems: FoundGem[]; total: number }> {
    let query = db
        .selectFrom('game_gems as g')
        .leftJoin('game_gem_level_requirements as r', (join) =>
            join.onRef('r.snapshot_id', '=', 'g.snapshot_id').onRef('r.progression', '=', 'g.progression').onRef('r.gem_level', '=', 'g.tier'),
        )
        .where('g.snapshot_id', '=', snapshotId)
        .where('g.tier', '>', 0);

    if (filters.weapon) {
        const pattern = '%' + escapeLike(filters.weapon) + '%';

        query = query.where(sql<boolean>`EXISTS (SELECT 1 FROM unnest(g.weapon_classes) AS c WHERE c ILIKE ${pattern})`);
    }

    if (filters.tag) query = query.where(sql<boolean>`EXISTS (SELECT 1 FROM unnest(g.tags) AS t WHERE lower(t) = ${filters.tag.toLowerCase()})`);

    if (filters.kind) query = query.where('g.kind', '=', filters.kind);

    if (filters.maxTier !== undefined) query = query.where('g.tier', '<=', filters.maxTier);

    if (filters.maxLevel !== undefined) query = query.where('r.required_level', '<=', filters.maxLevel);

    const { total } = await query.select((eb) => eb.fn.countAll<string>().as('total')).executeTakeFirstOrThrow();
    const gems = await query
        .select(GEM_COLUMNS.map((column) => `g.${column}` as const))
        .select('r.required_level')
        .orderBy('g.tier')
        .orderBy('g.name')
        .limit(filters.limit)
        .execute();

    return { gems, total: Number(total) };
}
