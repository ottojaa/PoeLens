import { extractAreas, extractQuestRewards, extractUncutGems } from './extract-campaign.js';
import { extractGems, extractLevelRequirements } from './extract-gems.js';
import type { Tables } from './tables.js';
import type { AscendancyNode, BaseItem, GameData } from './types.js';

/** Every named item base, once per id. */
function extractBaseItems(tables: Tables): BaseItem[] {
    const byId = new Map(tables.BaseItemTypes.filter((row) => row.Id && row.Name.trim()).map((row) => [row.Id, row.Name.trim()]));

    return [...byId].map(([metadataId, name]) => ({ metadataId, name }));
}

/** Everything one load stores, from the parsed game tables and the passive tree's ascendancy nodes. */
export function extractGameData(tables: Tables, ascendancyNodes: AscendancyNode[]): GameData {
    const gems = extractGems(tables);
    const levelRequirements = extractLevelRequirements(tables, gems);
    const uncutGems = extractUncutGems(tables);

    return {
        gems,
        levelRequirements,
        questRewards: extractQuestRewards(tables, levelRequirements, uncutGems),
        uncutGems,
        areas: extractAreas(tables),
        ascendancyNodes,
        baseItems: extractBaseItems(tables),
    };
}
