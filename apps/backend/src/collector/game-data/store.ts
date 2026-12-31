import type { Game } from '@poelens/shared';
import type { Insertable, Kysely, Transaction } from 'kysely';
import type { Database } from '../../db/schema.js';
import { toMismatchWarning, toStoredMismatch, type RowLengthMismatch } from './mismatch.js';
import { toCounts, type GameData, type GameDataCounts } from './types.js';

export interface SnapshotIdentity {
    patchVersion: string;
    schemaCreatedAt: Date;
    treeVersion: string;
}

export interface StoredSnapshot extends SnapshotIdentity {
    id: number;
    loadedAt: Date;
    counts: GameDataCounts | null;
}

/** Rows per insert: the widest table has 14 columns, well under Postgres' 65,535 parameters. */
const BATCH = 1_000;

function toCountsOrNull(value: unknown): GameDataCounts | null {
    const counts = (value as { counts?: unknown } | null)?.counts;

    return counts && typeof counts === 'object' ? (counts as GameDataCounts) : null;
}

export async function loadCurrentSnapshot(db: Kysely<Database>, game: Game): Promise<StoredSnapshot | null> {
    const row = await db.selectFrom('game_data_snapshots').selectAll().where('game', '=', game).where('is_current', '=', true).executeTakeFirst();

    if (!row) return null;

    return {
        id: row.id,
        patchVersion: row.patch_version,
        schemaCreatedAt: row.schema_created_at,
        treeVersion: row.tree_version,
        loadedAt: row.loaded_at,
        counts: toCountsOrNull(row.counts),
    };
}

async function insertBatched<T extends keyof Database & string>(trx: Transaction<Database>, table: T, rows: Insertable<Database[T]>[]): Promise<void> {
    for (let start = 0; start < rows.length; start += BATCH) {
        // Kysely cannot narrow a generic table's insert type; the rows are typed by the caller.
        await trx
            .insertInto(table)
            .values(rows.slice(start, start + BATCH) as never)
            .execute();
    }
}

async function insertGemRows(trx: Transaction<Database>, id: number, data: GameData): Promise<void> {
    await insertBatched(
        trx,
        'game_gems',
        data.gems.map((gem) => ({
            snapshot_id: id,
            metadata_id: gem.metadataId,
            name: gem.name,
            kind: gem.kind,
            tier: gem.tier,
            progression: gem.progression,
            tags: gem.tags,
            weapon_requirement: gem.weaponRequirement,
            weapon_classes: gem.weaponClasses,
            str_pct: gem.strPct,
            dex_pct: gem.dexPct,
            int_pct: gem.intPct,
            description: gem.description,
            support_text: gem.supportText,
        })),
    );
    await insertBatched(
        trx,
        'game_gem_level_requirements',
        data.levelRequirements.map((row) => ({ snapshot_id: id, progression: row.progression, gem_level: row.gemLevel, required_level: row.requiredLevel })),
    );
    await insertBatched(
        trx,
        'game_uncut_gems',
        data.uncutGems.map((gem) => ({ snapshot_id: id, kind: gem.kind, gem_level: gem.gemLevel, name: gem.name, drop_level: gem.dropLevel })),
    );
}

async function insertCampaignRows(trx: Transaction<Database>, id: number, data: GameData): Promise<void> {
    await insertBatched(
        trx,
        'game_quest_rewards',
        data.questRewards.map((reward, position) => ({
            snapshot_id: id,
            position,
            act: reward.act,
            quest: reward.quest,
            offer: reward.offer,
            reward_flag: reward.rewardFlag,
            reward_kind: reward.kind,
            reward_name: reward.name,
            item_level: reward.itemLevel,
            gem_level: reward.gemLevel,
            gem_level_inferred: reward.gemLevelInferred,
            class_restriction: reward.classRestriction,
        })),
    );
    await insertBatched(
        trx,
        'game_areas',
        data.areas.map((area) => ({
            snapshot_id: id,
            area_id: area.areaId,
            name: area.name,
            act: area.act,
            area_level: area.areaLevel,
            is_town: area.isTown,
            has_waypoint: area.hasWaypoint,
        })),
    );
    await insertBatched(
        trx,
        'game_ascendancy_nodes',
        data.ascendancyNodes.map((node) => ({
            snapshot_id: id,
            node_id: node.nodeId,
            class: node.className,
            ascendancy: node.ascendancy,
            name: node.name,
            stats: node.stats,
            is_notable: node.isNotable,
            is_start: node.isStart,
        })),
    );
}

export interface NewSnapshot extends SnapshotIdentity {
    game: Game;
    data: GameData;
    tree: unknown;
    /** Tables whose rows the schema measures wrongly: stored so that answers built from them can say so. */
    mismatches: RowLengthMismatch[];
}

/**
 * Stores a snapshot and makes it current, in one transaction: readers see the old snapshot or the new one, never half
 * of one. A snapshot of the same patch (an earlier load with an older schema or tree) is replaced; other patches stay.
 */
export async function saveSnapshot(db: Kysely<Database>, snapshot: NewSnapshot): Promise<number> {
    return db.transaction().execute(async (trx) => {
        await trx.deleteFrom('game_data_snapshots').where('game', '=', snapshot.game).where('patch_version', '=', snapshot.patchVersion).execute();
        await trx.updateTable('game_data_snapshots').set({ is_current: false }).where('game', '=', snapshot.game).where('is_current', '=', true).execute();

        const { id } = await trx
            .insertInto('game_data_snapshots')
            .values({
                game: snapshot.game,
                patch_version: snapshot.patchVersion,
                schema_created_at: snapshot.schemaCreatedAt,
                tree_version: snapshot.treeVersion,
                is_current: true,
                counts: JSON.stringify({
                    counts: toCounts(snapshot.data),
                    warnings: snapshot.mismatches.map(toMismatchWarning),
                    rowLengthMismatches: snapshot.mismatches.map(toStoredMismatch),
                }),
            })
            .returning('id')
            .executeTakeFirstOrThrow();

        await insertGemRows(trx, id, snapshot.data);
        await insertCampaignRows(trx, id, snapshot.data);
        await insertBatched(
            trx,
            'game_base_items',
            snapshot.data.baseItems.map((item) => ({ snapshot_id: id, metadata_id: item.metadataId, name: item.name })),
        );
        await trx
            .insertInto('game_passive_trees')
            .values({ snapshot_id: id, data: JSON.stringify(snapshot.tree) })
            .execute();

        return id;
    });
}
