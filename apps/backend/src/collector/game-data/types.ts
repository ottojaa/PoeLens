import type { GemKind, QuestRewardKind } from '../../db/schema.js';

/** What one load extracts from the game tables and the passive tree, ready to store. */

export interface Gem {
    metadataId: string;
    name: string;
    kind: GemKind;
    tier: number;
    progression: string;
    tags: string[];
    weaponRequirement: string | null;
    weaponClasses: string[];
    strPct: number;
    dexPct: number;
    intPct: number;
    description: string | null;
    supportText: string | null;
}

export interface LevelRequirement {
    progression: string;
    gemLevel: number;
    requiredLevel: number;
}

export interface QuestReward {
    act: number;
    quest: string;
    offer: string;
    rewardFlag: string | null;
    kind: QuestRewardKind;
    name: string;
    itemLevel: number | null;
    gemLevel: number | null;
    gemLevelInferred: boolean;
    classRestriction: string[];
}

export interface UncutGem {
    kind: Exclude<QuestRewardKind, 'item'>;
    gemLevel: number;
    name: string;
    dropLevel: number;
}

export interface Area {
    areaId: string;
    name: string;
    act: number;
    areaLevel: number;
    isTown: boolean;
    hasWaypoint: boolean;
}

export interface AscendancyNode {
    nodeId: string;
    className: string;
    ascendancy: string;
    name: string;
    stats: string[];
    isNotable: boolean;
    isStart: boolean;
}

/** Any item base in the game: how a name maps to the id GGG's own APIs use. Names repeat (a currency and a quest item). */
export interface BaseItem {
    metadataId: string;
    name: string;
}

export interface GameData {
    gems: Gem[];
    levelRequirements: LevelRequirement[];
    questRewards: QuestReward[];
    uncutGems: UncutGem[];
    areas: Area[];
    ascendancyNodes: AscendancyNode[];
    baseItems: BaseItem[];
}

/** Rows per table: stored with each snapshot, and what the next load is compared with. */
export type GameDataCounts = Record<keyof GameData, number>;

export function toCounts(data: GameData): GameDataCounts {
    return {
        gems: data.gems.length,
        levelRequirements: data.levelRequirements.length,
        questRewards: data.questRewards.length,
        uncutGems: data.uncutGems.length,
        areas: data.areas.length,
        ascendancyNodes: data.ascendancyNodes.length,
        baseItems: data.baseItems.length,
    };
}

/** The progression ordinary skill gems level with: what quest uncut-gem levels are inferred from. */
export const REGULAR_PROGRESSION = 'PoE2GemProgressionRegular';
