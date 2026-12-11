import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.js';
import type { Principal } from '../services/api-tokens/index.js';
import type { ToolContext } from './context.js';
import { registerDashboardTools } from './tools/dashboards.js';
import { registerDraftTools, type PanelDraft } from './tools/draft.js';
import { registerGameCampaignTools } from './tools/game-campaign.js';
import { registerGameDataTools } from './tools/game-data.js';
import { registerMoverTools } from './tools/movers.js';
import { registerPlayerGuide } from './tools/player-guide.js';
import { registerPriceTools } from './tools/prices.js';
import { registerWatchlistTools } from './tools/watchlist.js';

const INSTRUCTIONS = [
    "PoeLens: Path of Exile economy prices (from poe.ninja), the caller's own watchlist and dashboards, and Path of Exile 2 game data.",
    'Items can be given by name or by numeric id. Defaults: game poe2, league current, unit auto.',
    'Writes (watch_item, unwatch_item and the dashboard writes) only take an exact item name or id; when an answer says "Did you mean", ask the user which one before trying again, or use search_items to find the exact name.',
    'Dashboards are tabs of panels; a panel holds blocks of four types: price (items, each priced in the panel unit or in another item, as rows, cards or charts), list (a category ranked by price or by how far prices rose or fell), text (one line of markdown, links included) and heading.',
    'To change a dashboard: list_dashboards for its id and revision, get_panel for block ids, then create_panel, add_blocks, update_block, remove_block or move_block with that revision.',
    'Each write answers with the new revision; a write on an old revision is refused, because the dashboard changed elsewhere: read it again and redo the change.',
    "PoeLens also has Path of Exile 2 game data read from the current patch's own files: gems (tier, tags, weapon, required level), campaign quest rewards, areas and ascendancy passives (get_gem, find_gems, get_gem_acquisition, get_quest_rewards, get_ascendancy, search_game_data).",
    'Prefer it over what you remember about PoE2, which may predate the patch: every answer names the patch it comes from, and parts marked inferred or not in the data should be passed on as such.',
    'The user is an experienced PoE2 player looking up items, gems, prices and what fits their build. Answer like a fellow player: straight to the point, no explaining basics or slang, but never trim the detail that decides the answer.',
    "This is PoE2, not PoE1: crafting, support gems (sockets are in the skill gem) and damage conversion work differently, so don't carry PoE1 mechanics over; where PoeLens data lacks something, say you aren't sure.",
    "Name each price's source. For what fits a build, work from the build link the user gives, return at most three picks, best first, and say when nothing fits. Don't rank builds or predict prices.",
    'For item picks, crafting or corrupting, damage conversion, support gems, defences, prices or levelling, first read that topic with get_player_guide (one topic per call; no topic lists them).',
].join(' ');

const DRAFT_INSTRUCTIONS = [
    'PoeLens panel builder: you build one dashboard panel, held as a draft that the user reviews before saving.',
    'Find exact item names with search_items, then add_blocks; get_draft shows the panel as it is now.',
    "For a build, a class or skills, read the current patch's Path of Exile 2 game data (search_game_data, get_gem, find_gems, get_gem_acquisition, get_quest_rewards, get_ascendancy) and, where useful, one get_player_guide topic.",
].join(' ');

export interface McpServerOptions {
    db: Kysely<Database>;
    /** Who is calling. Tools act as this user and read nothing else about the caller. */
    principal: Principal;
    log?: (error: unknown) => void;
    now?: () => Date;
}

/** One server per request (the transport is stateless): it knows the caller and nothing else. */
export function createMcpServer(options: McpServerOptions): McpServer {
    const ctx: ToolContext = {
        db: options.db,
        principal: options.principal,
        log: options.log ?? (() => undefined),
        now: options.now ?? (() => new Date()),
    };
    const server = new McpServer({ name: 'poelens', version: '1.0.0' }, { instructions: INSTRUCTIONS });

    registerPriceTools(server, ctx);
    registerMoverTools(server, ctx);
    registerWatchlistTools(server, ctx);
    registerGameDataTools(server, ctx);
    registerGameCampaignTools(server, ctx);
    registerDashboardTools(server, ctx);
    registerPlayerGuide(server);

    return server;
}

/**
 * The server a "Describe a panel" run talks to: the price reads, the game data and player guide (all read-only), and the
 * tools that edit its one draft panel. Nothing that reads or changes what the user has stored (watchlist, dashboards).
 */
export function createDraftMcpServer(options: McpServerOptions & { draft: PanelDraft }): McpServer {
    const ctx: ToolContext = {
        db: options.db,
        principal: options.principal,
        log: options.log ?? (() => undefined),
        now: options.now ?? (() => new Date()),
    };
    const server = new McpServer({ name: 'poelens', version: '1.0.0' }, { instructions: DRAFT_INSTRUCTIONS });

    registerPriceTools(server, ctx);
    registerMoverTools(server, ctx);
    registerGameDataTools(server, ctx);
    registerGameCampaignTools(server, ctx);
    registerPlayerGuide(server);
    registerDraftTools(server, ctx, options.draft);

    return server;
}
