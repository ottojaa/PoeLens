import { REGULAR_PROGRESSION, toCounts, type GameData, type GameDataCounts } from './types.js';

/**
 * The checks a load must pass before it replaces the current snapshot. A schema that lags a patch tends to shift
 * columns, which reads as garbage rather than as an error: tiers of 4,000, empty names, levels out of order. These
 * checks catch that shape of failure; any problem keeps the old snapshot.
 */

/** Smallest believable counts. 1.0 has about 1,000 gems, 200 quest rewards, 150 campaign areas and 400 ascendancy nodes. */
export const MINIMUM_COUNTS: GameDataCounts = {
    gems: 300,
    levelRequirements: 20,
    questRewards: 20,
    uncutGems: 20,
    areas: 50,
    ascendancyNodes: 100,
    baseItems: 300,
};

/** How far a count may fall against the current snapshot before the load looks broken rather than changed. */
const MAX_SHRINK = 0.2;

const MAX_GEM_LEVEL = 40;
const MAX_LEVEL = 100;

function inRange(value: number, min: number, max: number): boolean {
    return Number.isInteger(value) && value >= min && value <= max;
}

function checkCounts(counts: GameDataCounts, previous: GameDataCounts | null): string[] {
    return (Object.keys(MINIMUM_COUNTS) as (keyof GameDataCounts)[]).flatMap((name) => {
        if (counts[name] < MINIMUM_COUNTS[name]) return [`Too few ${name}: ${counts[name]}, expected at least ${MINIMUM_COUNTS[name]}`];

        const before = previous?.[name];

        if (before && counts[name] < before * (1 - MAX_SHRINK)) return [`${name} fell from ${before} to ${counts[name]}`];

        return [];
    });
}

function checkGems(data: GameData): string[] {
    const problems: string[] = [];
    const tiered = data.gems.filter((gem) => gem.tier > 0);

    if (data.gems.some((gem) => !inRange(gem.tier, 0, MAX_GEM_LEVEL))) problems.push('Gem tiers out of range');

    if (data.gems.some((gem) => !gem.progression)) problems.push('Gems without a level progression');

    if (tiered.length < data.gems.length / 4) problems.push(`Too few gems with a tier: ${tiered.length} of ${data.gems.length}`);

    if (!data.gems.some((gem) => gem.weaponClasses.length > 0)) problems.push('No gem has a weapon requirement');

    return problems;
}

function checkLevels(data: GameData): string[] {
    const regular = data.levelRequirements.filter((row) => row.progression === REGULAR_PROGRESSION).sort((a, b) => a.gemLevel - b.gemLevel);

    if (regular.length < 20) return [`The ${REGULAR_PROGRESSION} level table has ${regular.length} levels, expected 20 or more`];

    const ordered = regular.every((row, index) => index === 0 || row.requiredLevel >= (regular[index - 1]?.requiredLevel ?? 0));
    const sane = data.levelRequirements.every((row) => inRange(row.gemLevel, 0, MAX_GEM_LEVEL) && inRange(row.requiredLevel, 0, MAX_LEVEL));

    return ordered && sane ? [] : ['Required levels out of range or out of order'];
}

function checkCampaign(data: GameData): string[] {
    const problems: string[] = [];

    if (data.questRewards.filter((reward) => reward.kind === 'uncut_skill').length < 5) problems.push('Fewer than 5 quests reward uncut skill gems');

    if (data.questRewards.some((reward) => !inRange(reward.act, 0, 20) || (reward.itemLevel !== null && !inRange(reward.itemLevel, 1, MAX_LEVEL)))) {
        problems.push('Quest rewards with an act or item level out of range');
    }

    if (data.uncutGems.some((gem) => !inRange(gem.gemLevel, 1, MAX_GEM_LEVEL) || !inRange(gem.dropLevel, 0, MAX_LEVEL)))
        problems.push('Uncut gems out of range');

    if (data.areas.some((area) => !inRange(area.areaLevel, 0, MAX_LEVEL))) problems.push('Area levels out of range');

    return problems;
}

function checkTree(data: GameData): string[] {
    const ascendancies = new Set(data.ascendancyNodes.map((node) => node.ascendancy));

    return ascendancies.size < 10 ? [`Only ${ascendancies.size} ascendancies in the passive tree`] : [];
}

/** Every problem with a load, compared with the current snapshot's counts when there is one. Empty means it may be stored. */
export function validateGameData(data: GameData, previous: GameDataCounts | null): string[] {
    const problems = [...checkCounts(toCounts(data), previous), ...checkGems(data), ...checkLevels(data), ...checkCampaign(data), ...checkTree(data)];
    const blankNames = [...data.gems, ...data.questRewards, ...data.areas, ...data.ascendancyNodes].filter((row) => !row.name.trim()).length;

    return blankNames ? [...problems, `${blankNames} rows without a name`] : problems;
}
