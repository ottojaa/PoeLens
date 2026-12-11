import { z } from 'zod';
import { countBlocks } from '../mcp/panel-edit/describe-panel.js';

/** A tool call as it arrives at the run's MCP endpoint (JSON-RPC), as far as a progress line needs it. */
const ToolCallSchema = z.object({
    method: z.literal('tools/call'),
    params: z.object({ name: z.string(), arguments: z.record(z.unknown()).optional() }),
});

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === 'string') : []);

const quoted = (value: unknown): string => (typeof value === 'string' ? `“${value}”` : '');

function toBlockTypes(value: unknown): { type: string }[] {
    if (!Array.isArray(value)) return [];

    return value.flatMap((entry: unknown) =>
        typeof entry === 'object' && entry !== null && 'type' in entry && typeof entry.type === 'string' ? [{ type: entry.type }] : [],
    );
}

const STEPS: Record<string, (args: Record<string, unknown>) => string> = {
    search_items: (args) => `Finding ${quoted(args['query'])}`,
    get_prices: (args) => `Checking the prices of ${strings(args['items']).join(', ')}`,
    get_price_history: (args) => `Reading the price history of ${quoted(args['item'])}`,
    get_top_movers: () => 'Looking at what is moving',
    get_game_data_version: () => 'Checking the game data',
    search_game_data: (args) => `Looking up ${quoted(args['query'])} in the game data`,
    get_gem: (args) => `Reading the gem ${quoted(args['name'])}`,
    find_gems: () => 'Looking for gems',
    get_gem_acquisition: (args) => `Finding where to get ${quoted(args['name'])}`,
    get_quest_rewards: (args) => (typeof args['act'] === 'number' ? `Reading the quest rewards of act ${args['act']}` : 'Reading the quest rewards'),
    get_ascendancy: (args) => `Reading the ascendancy ${quoted(args['name'])}`,
    get_player_guide: (args) => (typeof args['topic'] === 'string' ? `Reading the player guide on ${args['topic']}` : 'Reading the player guide'),
    get_draft: () => 'Reading the panel',
    set_title: (args) => `Naming the panel ${quoted(args['title'])}`,
    add_blocks: (args) => `Adding ${countBlocks(toBlockTypes(args['blocks']))}`,
    update_block: () => 'Changing a block',
    remove_block: () => 'Removing a block',
    move_block: () => 'Moving a block',
};

/** The progress line for a request to the run's MCP endpoint: what Claude is doing, or null for anything but a tool call. */
export function toStepText(body: unknown): string | null {
    const call = ToolCallSchema.safeParse(body);

    if (!call.success) return null;

    const step = STEPS[call.data.params.name];

    return step ? step(call.data.params.arguments ?? {}) : null;
}
