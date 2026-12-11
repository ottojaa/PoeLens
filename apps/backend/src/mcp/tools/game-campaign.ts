import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { GameDataKind } from '../../collector/game-data/mismatch.js';
import type { GameDataVersion, GemRow, QuestRewardRow } from '../../services/game-data/index.js';
import { findGemByName, getAscendancy, getFirstAreaAtLevel, getGemLevels, getQuestRewards, getUncutGem, UNCUT_KIND } from '../../services/game-data/index.js';
import type { ToolContext } from '../context.js';
import { runTool, textResult } from '../errors.js';
import { gameDataHeader, gameInput, READ_ONLY, requireGameData, withGameDataCredit } from '../game-data-format.js';
import { unresolvedGem } from './game-data.js';

/** The kinds of data each answer reads, for the misread caveat. */
const ACQUISITION_KINDS: GameDataKind[] = ['gems', 'levelRequirements', 'questRewards', 'uncutGems', 'areas'];

/** "Uncut Skill Gem, item level 15 → gem level 5 (inferred from the item level)". */
function describeReward(reward: QuestRewardRow): string {
    const classes = reward.class_restriction.length ? ` [${reward.class_restriction.join('/')} only]` : '';

    if (reward.reward_kind === 'item') return reward.reward_name + classes;

    if (reward.gem_level === null) return `${reward.reward_name}, item level ${reward.item_level ?? '?'} (its gem level is not in the data)${classes}`;

    if (!reward.gem_level_inferred) return `${reward.reward_name}: gem level ${reward.gem_level}${classes}`;

    return `${reward.reward_name}, item level ${reward.item_level} → gem level ${reward.gem_level} (inferred from the item level)${classes}`;
}

/** Offers that share a reward-taken flag: once one pays out, the others probably cannot (the game marks them all taken). */
function sharedFlags(rewards: QuestRewardRow[]): Set<string> {
    const offersByFlag = new Map<string, Set<string>>();

    for (const reward of rewards) {
        if (reward.reward_flag) offersByFlag.set(reward.reward_flag, (offersByFlag.get(reward.reward_flag) ?? new Set()).add(reward.offer));
    }

    return new Set([...offersByFlag].filter(([, offers]) => offers.size > 1).map(([flag]) => flag));
}

const SHARED_NOTE = 'only one of the offers marked "shared" probably pays out: they share one reward-taken flag';

/** One line per offer: its rewards joined with "or" (a player picks one), in campaign order. */
function describeOffers(rewards: QuestRewardRow[]): string[] {
    const shared = sharedFlags(rewards);
    const offers = new Map<string, QuestRewardRow[]>();

    for (const reward of rewards) offers.set(reward.offer, [...(offers.get(reward.offer) ?? []), reward]);

    return [...offers.values()].map((group) => {
        const first = group[0] as QuestRewardRow;
        const mark = first.reward_flag && shared.has(first.reward_flag) ? ' (shared)' : '';

        return `Act ${first.act}, ${first.quest}${mark}: ${group.map(describeReward).join(' or ')}`;
    });
}

async function describeDrop(ctx: ToolContext, version: GameDataVersion, gem: GemRow): Promise<string> {
    const uncut = await getUncutGem(ctx.db, version.snapshotId, UNCUT_KIND[gem.kind], gem.tier);

    if (!uncut) return 'Drops: no stackable uncut gem of that level is in the data.';

    const area = await getFirstAreaAtLevel(ctx.db, version.snapshotId, uncut.drop_level);
    const where = area ? `; the first campaign area at that level is ${area.name} (Act ${area.act}, area level ${area.area_level})` : '';

    return `Drops: ${uncut.name} has drop level ${uncut.drop_level}, so it can drop from area level ${uncut.drop_level}${where}. Drop chances are not in the data.`;
}

async function describeAcquisition(ctx: ToolContext, version: GameDataVersion, gem: GemRow): Promise<string[]> {
    if (gem.tier <= 0) return [`${gem.name} has no tier: uncut gems do not offer it in this patch. It may come from an item, or not be obtainable.`];

    const levels = await getGemLevels(ctx.db, version.snapshotId, gem.progression);
    const required = levels.find((level) => level.gemLevel === gem.tier)?.requiredLevel;
    const uncutName = { skill: 'Uncut Skill Gem', support: 'Uncut Support Gem', spirit: 'Uncut Spirit Gem' }[gem.kind];
    const rewards = (await getQuestRewards(ctx.db, version.snapshotId, { uncutOnly: true })).filter((reward) => reward.reward_kind === UNCUT_KIND[gem.kind]);
    const enough = rewards.filter((reward) => reward.gem_level === null || reward.gem_level >= gem.tier);
    const quests = describeOffers(enough);

    return [
        `${gem.name}: ${gem.kind} gem, tier ${gem.tier}.`,
        `Earliest use: character level ${required === undefined ? 'unknown' : Math.max(required, 1)} (gem level ${gem.tier} needs it).`,
        `Made from: an ${uncutName} of level ${gem.tier} or higher. (Inferred: a tier-${gem.tier} gem is engraved from a level-${gem.tier} uncut gem; that a higher-level uncut gem also works is assumed, not read from the game.)`,
        quests.length ? `Quest rewards that give one, in campaign order:` : 'No quest reward gives one of a high enough level.',
        ...quests.map((line) => '  - ' + line),
        ...(quests.some((line) => line.includes('(shared)')) ? [`  Note: ${SHARED_NOTE}.`] : []),
        await describeDrop(ctx, version, gem),
        'Vendors: not in the game data (what vendors sell is decided by the game server).',
    ];
}

function registerAcquisition(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'get_gem_acquisition',
        {
            title: 'Where to get a gem',
            description:
                'For one gem: the earliest character level it can be used at, which uncut gem makes it, the campaign quests whose rewards give such an uncut gem (act and quest), and the area level uncut gems of that level start dropping at. Says which parts are inferred.',
            inputSchema: { name: z.string().trim().min(1).max(100).describe('The gem name, any case.'), game: gameInput },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const head = gameDataHeader(version, ctx.now(), ACQUISITION_KINDS);
                const lookup = await findGemByName(ctx.db, version.snapshotId, args.name);

                if (lookup.kind === 'unresolved') return textResult(withGameDataCredit(version, [head, unresolvedGem(args.name, lookup.candidates)]));

                return textResult(withGameDataCredit(version, [head, ...(await describeAcquisition(ctx, version, lookup.gem))]));
            }, ctx.log),
    );
}

function registerQuestRewards(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'get_quest_rewards',
        {
            title: 'Campaign quest rewards',
            description:
                'Campaign quest rewards in order, by act: uncut gems with their levels, and (with all: true) gear and currency. A player picks one reward per offer. Stat rewards (resistances, life, passive points) are not included.',
            inputSchema: {
                act: z.number().int().min(1).max(10).optional().describe('One act; all acts when left out.'),
                all: z.boolean().default(false).describe('Include gear and currency rewards, not just uncut gems.'),
                game: gameInput,
            },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const rewards = await getQuestRewards(ctx.db, version.snapshotId, { act: args.act, uncutOnly: !args.all });
                const offers = describeOffers(rewards);
                const notes = [
                    ...(offers.some((line) => line.includes('(shared)')) ? [`Note: ${SHARED_NOTE}.`] : []),
                    'Stat rewards (resistances, life, passive points) are not in this data.',
                ];

                return textResult(
                    withGameDataCredit(version, [
                        gameDataHeader(version, ctx.now(), ['questRewards']),
                        ...(offers.length ? offers : ['No rewards match.']),
                        ...notes,
                    ]),
                );
            }, ctx.log),
    );
}

function registerAscendancy(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'get_ascendancy',
        {
            title: 'Ascendancy passives',
            description: "An ascendancy's passive nodes and what each does, from GGG's passive tree export, e.g. Assassin or Infernalist. Notables first.",
            inputSchema: { name: z.string().trim().min(1).max(50).describe('The ascendancy name, any case, e.g. "Assassin".'), game: gameInput },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const head = gameDataHeader(version, ctx.now(), ['ascendancyNodes']);
                const lookup = await getAscendancy(ctx.db, version.snapshotId, args.name);

                if (lookup.kind === 'unresolved')
                    return textResult(withGameDataCredit(version, [head, `No ascendancy is named "${args.name}". Known: ${lookup.known.join(', ')}.`]));

                const nodes = lookup.nodes.map((node) => {
                    const label = node.is_start ? ' (start)' : node.is_notable ? ' (notable)' : '';

                    return `- ${node.name}${label}: ${node.stats.join('; ') || 'no stats'}`;
                });

                return textResult(withGameDataCredit(version, [head, `${lookup.ascendancy} (${lookup.className}): ${lookup.nodes.length} nodes`, ...nodes]));
            }, ctx.log),
    );
}

export function registerGameCampaignTools(server: McpServer, ctx: ToolContext) {
    registerAcquisition(server, ctx);
    registerQuestRewards(server, ctx);
    registerAscendancy(server, ctx);
}
