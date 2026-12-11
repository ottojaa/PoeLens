import type { Kysely, Selectable } from 'kysely';
import type { Database, GameAreasTable, GameQuestRewardsTable, GameUncutGemsTable, GemKind, QuestRewardKind } from '../../db/schema.js';

export type QuestRewardRow = Omit<Selectable<GameQuestRewardsTable>, 'snapshot_id'>;
export type AreaRow = Omit<Selectable<GameAreasTable>, 'snapshot_id'>;
export type UncutGemRow = Omit<Selectable<GameUncutGemsTable>, 'snapshot_id'>;

/** The kind of uncut gem that engraves a gem of each kind. */
export const UNCUT_KIND: Record<GemKind, Exclude<QuestRewardKind, 'item'>> = { skill: 'uncut_skill', support: 'uncut_support', spirit: 'uncut_spirit' };

export interface QuestRewardFilters {
    act?: number;
    /** Only uncut gems (any kind), leaving out gear and currency. */
    uncutOnly?: boolean;
}

export async function getQuestRewards(db: Kysely<Database>, snapshotId: number, filters: QuestRewardFilters): Promise<QuestRewardRow[]> {
    let query = db
        .selectFrom('game_quest_rewards')
        .select([
            'position',
            'act',
            'quest',
            'offer',
            'reward_flag',
            'reward_kind',
            'reward_name',
            'item_level',
            'gem_level',
            'gem_level_inferred',
            'class_restriction',
        ])
        .where('snapshot_id', '=', snapshotId);

    if (filters.act !== undefined) query = query.where('act', '=', filters.act);

    if (filters.uncutOnly) query = query.where('reward_kind', '!=', 'item');

    return query.orderBy('position').execute();
}

/** The stackable uncut gem of a kind and level: its name and the area level it starts dropping at. */
export async function getUncutGem(db: Kysely<Database>, snapshotId: number, kind: UncutGemRow['kind'], gemLevel: number): Promise<UncutGemRow | null> {
    const row = await db
        .selectFrom('game_uncut_gems')
        .select(['kind', 'gem_level', 'name', 'drop_level'])
        .where('snapshot_id', '=', snapshotId)
        .where('kind', '=', kind)
        .where('gem_level', '=', gemLevel)
        .executeTakeFirst();

    return row ?? null;
}

/** The first campaign area (by act, then level) at or above an area level: where a drop of that level can first happen. */
export async function getFirstAreaAtLevel(db: Kysely<Database>, snapshotId: number, areaLevel: number): Promise<AreaRow | null> {
    const row = await db
        .selectFrom('game_areas')
        .select(['area_id', 'name', 'act', 'area_level', 'is_town', 'has_waypoint'])
        .where('snapshot_id', '=', snapshotId)
        .where('is_town', '=', false)
        .where('area_level', '>=', areaLevel)
        .orderBy('act')
        .orderBy('area_level')
        .orderBy('area_id')
        .executeTakeFirst();

    return row ?? null;
}
