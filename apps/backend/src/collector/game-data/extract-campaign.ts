import type { QuestRewardKind } from '../../db/schema.js';
import { at } from './extract-gems.js';
import type { Tables } from './tables.js';
import { REGULAR_PROGRESSION, type Area, type LevelRequirement, type QuestReward, type UncutGem } from './types.js';

type UncutKind = Exclude<QuestRewardKind, 'item'>;

/** Item classes of uncut gems: the stackable ones ("UncutSkillGemStackable") and the older ones quests still hand out ("UncutSkillGem_OLD"). */
function toUncutKind(itemClassId: string): UncutKind | null {
    if (itemClassId.startsWith('UncutSkillGem')) return 'uncut_skill';

    if (itemClassId.startsWith('UncutSupportGem')) return 'uncut_support';

    if (itemClassId.startsWith('UncutReservationGem')) return 'uncut_spirit';

    return null;
}

/** The stackable uncut gems, one per kind and level, with the area level they start dropping at. */
export function extractUncutGems(tables: Tables): UncutGem[] {
    return tables.UncutGemTiers.flatMap((row): UncutGem[] => {
        const kind = toUncutKind(at(tables.ItemClasses, row.ItemClass)?.Id ?? '');
        const base = at(tables.BaseItemTypes, row.BaseItemTypes);

        if (!kind || !base) return [];

        return [{ kind, gemLevel: row.Tier, name: base.Name, dropLevel: base.DropLevel }];
    });
}

/**
 * The gem level of an uncut gem a quest gives at an item level: the highest gem level whose required character level
 * the item level reaches. This is inferred, not read: it reproduces every level poe2db lists for quest rewards
 * (item level 15 is level 5, 55 is 13). Support gems have no such mapping, so they get none.
 */
export function inferGemLevel(itemLevel: number, regular: LevelRequirement[]): number | null {
    const reached = regular.filter((row) => row.requiredLevel <= itemLevel).map((row) => row.gemLevel);

    return reached.length ? Math.max(...reached) : null;
}

function toGemLevel(kind: QuestRewardKind, itemLevel: number, stackable: UncutGem | undefined, regular: LevelRequirement[]) {
    if (stackable) return { gemLevel: stackable.gemLevel, gemLevelInferred: false };

    if (kind !== 'uncut_skill' && kind !== 'uncut_spirit') return { gemLevel: null, gemLevelInferred: false };

    const gemLevel = inferGemLevel(itemLevel, regular);

    return { gemLevel, gemLevelInferred: gemLevel !== null };
}

/** Quest rewards in campaign order (act, then the order the game lists the offers in). Quest items are left out. */
export function extractQuestRewards(tables: Tables, levels: LevelRequirement[], uncutGems: UncutGem[]): QuestReward[] {
    const regular = levels.filter((row) => row.progression === REGULAR_PROGRESSION);
    const stackables = new Map(uncutGems.map((gem) => [gem.name, gem]));
    const rows = tables.QuestRewards.flatMap((row) => {
        const offer = at(tables.QuestRewardOffers, row.RewardOffer);
        const quest = at(tables.Quest, offer?.QuestKey);
        const item = at(tables.BaseItemTypes, row.Reward);
        const itemClass = at(tables.ItemClasses, item?.ItemClass)?.Id ?? '';

        if (!offer || !quest || !item || itemClass === 'QuestItem') return [];

        const kind = toUncutKind(itemClass) ?? 'item';
        const reward: QuestReward = {
            act: quest.Act,
            quest: quest.Name,
            offer: offer.Id,
            rewardFlag: at(tables.QuestFlags, offer.QuestFlag)?.Id ?? null,
            kind,
            name: item.Name,
            itemLevel: row.RewardLevel > 0 ? row.RewardLevel : null,
            ...toGemLevel(kind, row.RewardLevel, kind === 'item' ? undefined : stackables.get(item.Name), regular),
            classRestriction: row.Characters.flatMap((character) => at(tables.Characters, character)?.Name ?? []),
        };

        return [{ reward, order: [quest.Act, offer._index, row.RewardOrder, row._index] }];
    });

    return rows.sort((a, b) => compareOrder(a.order, b.order)).map((row) => row.reward);
}

function compareOrder(a: number[], b: number[]): number {
    for (let index = 0; index < a.length; index += 1) {
        const difference = (a[index] ?? 0) - (b[index] ?? 0);

        if (difference) return difference;
    }

    return 0;
}

/** Campaign areas: ids like "G1_4" or "G2_town". World maps, hideouts and endgame maps are left out. */
export function extractAreas(tables: Tables): Area[] {
    return tables.WorldAreas.flatMap((row): Area[] => {
        if (!/^G\d+_/.test(row.Id) || row.Id.includes('WorldMap') || row.IsHideout || row.IsMapArea || !row.Name) return [];

        return [{ areaId: row.Id, name: row.Name, act: row.Act, areaLevel: row.AreaLevel, isTown: row.IsTown, hasWaypoint: row.HasWaypoint }];
    });
}
