import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { MAX_PANEL_TITLE, type Game, type Panel } from '@poelens/shared';
import { z } from 'zod';
import type { ToolContext } from '../context.js';
import { runTool, textResult } from '../errors.js';
import { BlockChangesSchema, BlockInputSchema, toBlocks, toChangedBlocks } from '../panel-edit/block-input.js';
import { countBlocks, describePanelBlocks } from '../panel-edit/describe-panel.js';
import { findBlock, insertBlocks, moveBlock, removeBlock, replaceBlock } from '../panel-edit/panel-ops.js';

/** The panel a "Describe a panel" request is building: held in memory, never saved here. The editor gets it at the end. */
export interface PanelDraft {
    game: Game;
    panel: Pick<Panel, 'title' | 'unit' | 'blocks'>;
}

const WRITE = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false } as const;
const DRAFT_ID = 'draft';
const blockId = z.string().trim().min(1).max(64).describe('The block id, from get_draft.');

/** The draft as the one panel the panel edits work on. */
const toPanels = (draft: PanelDraft): Panel[] => [{ id: DRAFT_ID, x: 0, y: 0, w: 1, h: 1, hideOnPhone: false, ...draft.panel }];

async function apply(ctx: ToolContext, draft: PanelDraft, change: (panels: Panel[]) => Promise<Panel[]> | Panel[], done: string) {
    const [panel] = await change(toPanels(draft));

    if (panel) draft.panel = { ...draft.panel, blocks: panel.blocks };

    return textResult([done, ...(await describePanelBlocks(ctx.db, draft.game, draft.panel))].join('\n'));
}

function registerDraftReads(server: McpServer, ctx: ToolContext, draft: PanelDraft) {
    server.registerTool(
        'get_draft',
        {
            title: 'The panel',
            description: "The panel being built: its title, its price unit and its blocks with their ids. Read it before changing a panel that isn't empty.",
            inputSchema: {},
            annotations: { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false },
        },
        () =>
            runTool(async () => {
                const unit = draft.panel.unit ?? 'the page’s unit';

                return textResult(
                    [`Title: ${draft.panel.title || '(none)'}`, `Prices in: ${unit}`, ...(await describePanelBlocks(ctx.db, draft.game, draft.panel))].join(
                        '\n',
                    ),
                );
            }, ctx.log),
    );

    server.registerTool(
        'set_title',
        {
            title: 'Name the panel',
            description: 'Sets the panel title: short, a few words.',
            inputSchema: { title: z.string().trim().max(MAX_PANEL_TITLE) },
            annotations: { ...WRITE, idempotentHint: true },
        },
        (args) =>
            runTool(async () => {
                draft.panel = { ...draft.panel, title: args.title };

                return textResult(`The panel is now titled "${args.title}".`);
            }, ctx.log),
    );
}

function registerDraftWrites(server: McpServer, ctx: ToolContext, draft: PanelDraft) {
    const lookup = { db: ctx.db, game: draft.game };

    server.registerTool(
        'add_blocks',
        {
            title: 'Add blocks',
            description: 'Adds blocks to the panel, at the end or before `index`.',
            inputSchema: {
                blocks: z.array(BlockInputSchema).min(1).max(20).describe('The blocks to add, in order.'),
                index: z.number().int().min(0).optional().describe('Put them before the block at this index (0 is the top). Default: at the end.'),
            },
            annotations: WRITE,
        },
        (args) =>
            runTool(async () => {
                const blocks = (await Promise.all(args.blocks.map((input) => toBlocks(lookup, input)))).flat();

                return apply(ctx, draft, (panels) => insertBlocks(panels, DRAFT_ID, blocks, args.index), `Added ${countBlocks(blocks)}. The panel now:`);
            }, ctx.log),
    );

    server.registerTool(
        'update_block',
        {
            title: 'Change a block',
            description: "Changes some settings of one block, keeping the rest. Only the block type's own fields apply.",
            inputSchema: { block: blockId, changes: BlockChangesSchema },
            annotations: WRITE,
        },
        (args) =>
            runTool(
                () =>
                    apply(
                        ctx,
                        draft,
                        async (panels) => replaceBlock(panels, args.block, await toChangedBlocks(lookup, findBlock(panels, args.block).block, args.changes)),
                        'Changed the block. The panel now:',
                    ),
                ctx.log,
            ),
    );

    server.registerTool(
        'remove_block',
        {
            title: 'Remove a block',
            description: 'Removes one block from the panel.',
            inputSchema: { block: blockId },
            annotations: { ...WRITE, destructiveHint: true },
        },
        (args) => runTool(() => apply(ctx, draft, (panels) => removeBlock(panels, args.block), 'Removed the block. The panel now:'), ctx.log),
    );

    server.registerTool(
        'move_block',
        {
            title: 'Move a block',
            description: 'Moves a block to another place in the panel.',
            inputSchema: { block: blockId, index: z.number().int().min(0).describe('Its new index, counted without the block itself (0 is the top).') },
            annotations: WRITE,
        },
        (args) => runTool(() => apply(ctx, draft, (panels) => moveBlock(panels, args.block, DRAFT_ID, args.index), 'Moved the block. The panel now:'), ctx.log),
    );
}

/** The tools that build the one panel of a "Describe a panel" request. */
export function registerDraftTools(server: McpServer, ctx: ToolContext, draft: PanelDraft) {
    registerDraftReads(server, ctx, draft);
    registerDraftWrites(server, ctx, draft);
}
