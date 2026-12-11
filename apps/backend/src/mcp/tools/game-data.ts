import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { GameDataKind } from '../../collector/game-data/mismatch.js';
import { findGemByName, findGems, getGemLevels, searchGameData, type FoundGem, type GemRow } from '../../services/game-data/index.js';
import type { ToolContext } from '../context.js';
import { runTool, textResult } from '../errors.js';
import { formatAge } from '../format.js';
import { formatAttributes, gameDataHeader, gameInput, READ_ONLY, requireGameData, withGameDataCredit } from '../game-data-format.js';

/** The kinds of data each answer reads, for the misread caveat. */
const ALL_KINDS: GameDataKind[] = ['gems', 'levelRequirements', 'uncutGems', 'questRewards', 'areas', 'ascendancyNodes'];
const SEARCH_KINDS: GameDataKind[] = ['gems', 'ascendancyNodes', 'questRewards', 'areas'];
const GEM_KINDS: GameDataKind[] = ['gems', 'levelRequirements'];

const gemName = z.string().trim().min(1).max(100).describe('The gem name, any case, e.g. "Blade of Night".');

function registerVersion(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'get_game_data_version',
        {
            title: 'Game data version',
            description:
                'Which game patch the loaded game data (gems, quest rewards, areas, ascendancies) comes from, when it was loaded, and how much there is.',
            inputSchema: { game: gameInput },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const counts = Object.entries(version.counts).map(([name, count]) => `${name} ${count}`);
                const lines = [
                    gameDataHeader(version, ctx.now(), ALL_KINDS),
                    `Patch ${version.patchVersion}, passive tree export ${version.treeVersion}, loaded ${version.loadedAt.toISOString()} (${formatAge(version.loadedAt, ctx.now())}).`,
                    `Rows: ${counts.join(', ')}.`,
                    ...(version.warnings.length ? [`Load warnings: ${version.warnings.join('; ')}`] : []),
                ];

                return textResult(withGameDataCredit(version, lines));
            }, ctx.log),
    );
}

function registerSearch(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'search_game_data',
        {
            title: 'Search game data',
            description:
                'Fuzzy search by name across gems, ascendancies, ascendancy passives, quests and campaign areas. Use it to find exact names before get_gem, get_gem_acquisition or get_ascendancy.',
            inputSchema: {
                query: z.string().trim().min(2).max(100).describe('Part of a name; typos are forgiven.'),
                limit: z.number().int().min(1).max(50).default(15).describe('How many matches at most.'),
                game: gameInput,
            },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const matches = await searchGameData(ctx.db, version.snapshotId, args.query, args.limit);
                const lines = matches.length ? matches.map((match) => `${match.kind}: ${match.name} (${match.detail})`) : [`Nothing matches "${args.query}".`];

                return textResult(withGameDataCredit(version, [gameDataHeader(version, ctx.now(), SEARCH_KINDS), ...lines]));
            }, ctx.log),
    );
}

function describeGem(gem: GemRow): string[] {
    const tier = gem.tier > 0 ? `tier ${gem.tier}` : 'no tier (uncut gems do not offer it in this patch: it may come from an item, or be unavailable)';

    return [
        `${gem.name}: ${gem.kind} gem, ${tier}`,
        `Tags: ${gem.tags.join(', ') || 'none'}`,
        `Weapon: ${gem.weapon_requirement ?? 'no requirement'}`,
        `Attribute split: ${formatAttributes(gem)}`,
        ...(gem.description ? [`Description: ${gem.description}`] : []),
        ...(gem.support_text ? [`Support: ${gem.support_text}`] : []),
    ];
}

function registerGetGem(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'get_gem',
        {
            title: 'Gem details',
            description:
                'One gem: kind (skill, support or spirit), tier, tags, weapon requirement, attribute split, description, and the character level each gem level needs. Per-level damage numbers are not included. For where to get it, use get_gem_acquisition.',
            inputSchema: { name: gemName, game: gameInput },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const head = gameDataHeader(version, ctx.now(), GEM_KINDS);
                const lookup = await findGemByName(ctx.db, version.snapshotId, args.name);

                if (lookup.kind === 'unresolved') return textResult(withGameDataCredit(version, [head, unresolvedGem(args.name, lookup.candidates)]));

                const levels = (await getGemLevels(ctx.db, version.snapshotId, lookup.gem.progression)).filter(
                    (level) => level.gemLevel >= Math.max(lookup.gem.tier, 1),
                );
                const levelLine = levels.map((level) => `${level.gemLevel}: ${level.requiredLevel}`).join(', ');

                return textResult(
                    withGameDataCredit(version, [head, ...describeGem(lookup.gem), `Required character level by gem level: ${levelLine || 'not in the data'}`]),
                );
            }, ctx.log),
    );
}

/** What to say when a gem name is not exact. */
export function unresolvedGem(name: string, candidates: string[]): string {
    if (!candidates.length) return `No gem is named "${name}". Try search_game_data.`;

    return `No gem is named exactly "${name}". Did you mean: ${candidates.join(', ')}?`;
}

function describeFound(gem: FoundGem): string {
    const level = gem.required_level === null ? '' : `, usable from level ${Math.max(gem.required_level, 1)}`;
    const weapon = gem.weapon_requirement ? ` | ${gem.weapon_requirement}` : '';

    return `${gem.name}: ${gem.kind}, tier ${gem.tier}${level}${weapon} | ${gem.tags.join(', ')}`;
}

function describeCount(total: number, shown: number): string {
    if (total === 0) return 'No gems match.';

    if (total > shown) return `${total} gems match; the first ${shown}:`;

    return total === 1 ? '1 gem matches.' : `${total} gems match.`;
}

function registerFindGems(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'find_gems',
        {
            title: 'Find gems',
            description:
                'Gems matching filters, lowest tier first: weapon, tag, kind, highest tier, highest character level. E.g. dagger attacks up to tier 5: weapon "dagger", tag "attack", max_tier 5. Only gems uncut gems can make (tier 1 and up).',
            inputSchema: {
                weapon: z.string().trim().min(2).max(50).optional().describe('Part of a weapon class name, e.g. "dagger", "bow", "quarterstaff".'),
                tag: z.string().trim().min(2).max(50).optional().describe('A gem tag, e.g. "attack", "spell", "minion", "fire", "aoe".'),
                kind: z.enum(['skill', 'support', 'spirit']).optional().describe('skill, support or spirit (persistent buffs that reserve spirit).'),
                max_tier: z.number().int().min(1).max(20).optional().describe('Highest gem tier.'),
                max_level: z.number().int().min(1).max(100).optional().describe('Highest character level: only gems usable at that level.'),
                limit: z.number().int().min(1).max(100).default(40).describe('How many gems at most.'),
                game: gameInput,
            },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const version = await requireGameData(ctx, args.game);
                const filters = { weapon: args.weapon, tag: args.tag, kind: args.kind, maxTier: args.max_tier, maxLevel: args.max_level, limit: args.limit };
                const { gems, total } = await findGems(ctx.db, version.snapshotId, filters);
                const summary = describeCount(total, gems.length);

                return textResult(withGameDataCredit(version, [gameDataHeader(version, ctx.now(), GEM_KINDS), summary, ...gems.map(describeFound)]));
            }, ctx.log),
    );
}

export function registerGameDataTools(server: McpServer, ctx: ToolContext) {
    registerVersion(server, ctx);
    registerSearch(server, ctx);
    registerGetGem(server, ctx);
    registerFindGems(server, ctx);
}
