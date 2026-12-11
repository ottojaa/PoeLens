import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DashboardChangedError, GameSchema, MAX_PANEL_TITLE, type Dashboard, type Game, type Panel } from '@poelens/shared';
import { z } from 'zod';
import { listDashboards, saveDashboard } from '../../services/dashboards/index.js';
import type { ToolContext } from '../context.js';
import { runTool, textResult, ToolError } from '../errors.js';
import { BlockChangesSchema, BlockInputSchema, toBlocks, toChangedBlocks } from '../panel-edit/block-input.js';
import { countBlocks, describePanelBlocks } from '../panel-edit/describe-panel.js';
import { addPanel, findBlock, findPanel, insertBlocks, moveBlock, removeBlock, replaceBlock } from '../panel-edit/panel-ops.js';

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false } as const;
const WRITE = { readOnlyHint: false, idempotentHint: false, destructiveHint: false, openWorldHint: false } as const;

const game = GameSchema.default('poe2').describe('Which game the dashboards are for. Defaults to poe2.');
const dashboardId = z.string().trim().min(1).max(64).describe('The dashboard id, from list_dashboards.');
const revision = z
    .number()
    .int()
    .min(0)
    .describe('The dashboard revision the change is based on, from list_dashboards. A change on an older revision is refused.');
const blockId = z.string().trim().min(1).max(64).describe('The block id, from get_panel.');

/** What a write takes to say which dashboard, as which revision. */
const target = { dashboard: dashboardId, revision, game };

async function findDashboard(ctx: ToolContext, gameId: Game, id: string): Promise<Dashboard> {
    const { dashboards } = await listDashboards(ctx.db, ctx.principal.userId, gameId);
    const dashboard = dashboards.find((candidate) => candidate.id === id);

    if (dashboard) return dashboard;

    throw new ToolError(`No dashboard "${id}". Use list_dashboards for the ids: ${dashboards.map((entry) => `"${entry.name}" (${entry.id})`).join(', ')}.`);
}

const changedMessage = (from: number) =>
    `The dashboard changed since revision ${from} (in the browser or another call). Nothing was changed: read it again with list_dashboards or get_panel and redo the change on the new revision.`;

/**
 * Changes a stored dashboard through the same save the web app uses, so the change is laid out and validated the same
 * way, and a change based on an old revision is refused rather than overwriting what happened since.
 */
async function editDashboard(
    ctx: ToolContext,
    args: { dashboard: string; revision: number; game: Game },
    change: (panels: Panel[]) => Promise<Panel[]> | Panel[],
): Promise<Dashboard> {
    const dashboard = await findDashboard(ctx, args.game, args.dashboard);

    if (dashboard.revision !== args.revision) throw new ToolError(changedMessage(args.revision));

    const panels = await change(dashboard.panels);

    try {
        return await saveDashboard(ctx.db, ctx.principal.userId, dashboard.id, { revision: args.revision, name: dashboard.name, panels });
    } catch (error) {
        if (error instanceof DashboardChangedError) throw new ToolError(changedMessage(args.revision));

        throw error;
    }
}

/** The answer to a write: what was done, the new revision, and the panel as it is now. */
async function answer(ctx: ToolContext, saved: Dashboard, panelId: string, done: string) {
    const panel = findPanel(saved.panels, panelId);
    const lines = await describePanelBlocks(ctx.db, saved.game, panel);

    return textResult(
        [`${done} Dashboard "${saved.name}" is now at revision ${saved.revision}.`, `Panel "${panel.title || 'Untitled'}" (${panel.id}):`, ...lines].join('\n'),
    );
}

function registerReads(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'list_dashboards',
        {
            title: 'Dashboards',
            description:
                "The caller's dashboards (tabs) with their ids and revisions, and each panel's id, title and blocks in short. Read this before changing a dashboard.",
            inputSchema: { game },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const { dashboards } = await listDashboards(ctx.db, ctx.principal.userId, args.game);
                const lines = dashboards.flatMap((dashboard) => [
                    `Dashboard "${dashboard.name}" (id ${dashboard.id}, revision ${dashboard.revision}):`,
                    ...(dashboard.panels.length
                        ? dashboard.panels.map((panel) => `  - panel "${panel.title || 'Untitled'}" (id ${panel.id}): ${countBlocks(panel.blocks)}`)
                        : ['  (no panels)']),
                ]);

                return textResult(lines.join('\n'));
            }, ctx.log),
    );

    server.registerTool(
        'get_panel',
        {
            title: 'Panel',
            description: "One panel's blocks in order, each with its id and settings (items by name).",
            inputSchema: { dashboard: dashboardId, panel: z.string().trim().min(1).max(64).describe('The panel id, from list_dashboards.'), game },
            annotations: READ_ONLY,
        },
        (args) =>
            runTool(async () => {
                const dashboard = await findDashboard(ctx, args.game, args.dashboard);
                const panel = findPanel(dashboard.panels, args.panel);
                const lines = await describePanelBlocks(ctx.db, dashboard.game, panel);

                return textResult(
                    [`Panel "${panel.title || 'Untitled'}" (${panel.id}) on "${dashboard.name}", revision ${dashboard.revision}:`, ...lines].join('\n'),
                );
            }, ctx.log),
    );
}

function registerPanelWrites(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'create_panel',
        {
            title: 'Create a panel',
            description: 'Adds a panel below the others on a dashboard, with a title and its first blocks.',
            inputSchema: {
                ...target,
                title: z.string().trim().max(MAX_PANEL_TITLE).describe('The panel title.'),
                blocks: z.array(BlockInputSchema).max(20).default([]).describe('The blocks, in order.'),
            },
            annotations: WRITE,
        },
        (args) =>
            runTool(async () => {
                let panelId = '';
                const saved = await editDashboard(ctx, args, async (panels) => {
                    const blocks = (await Promise.all(args.blocks.map((input) => toBlocks({ db: ctx.db, game: args.game }, input)))).flat();
                    const added = addPanel(panels, args.title, blocks);

                    panelId = added.panel.id;

                    return added.panels;
                });

                return answer(ctx, saved, panelId, `Created panel "${args.title || 'Untitled'}".`);
            }, ctx.log),
    );

    server.registerTool(
        'add_blocks',
        {
            title: 'Add blocks',
            description: 'Adds blocks to a panel, at the end or before `index`.',
            inputSchema: {
                ...target,
                panel: z.string().trim().min(1).max(64).describe('The panel id.'),
                blocks: z.array(BlockInputSchema).min(1).max(20).describe('The blocks to add, in order.'),
                index: z.number().int().min(0).optional().describe('Put them before the block at this index (0 is the top). Default: at the end.'),
            },
            annotations: WRITE,
        },
        (args) =>
            runTool(async () => {
                let added = '';
                const saved = await editDashboard(ctx, args, async (panels) => {
                    const blocks = (await Promise.all(args.blocks.map((input) => toBlocks({ db: ctx.db, game: args.game }, input)))).flat();

                    added = countBlocks(blocks);

                    return insertBlocks(panels, args.panel, blocks, args.index);
                });

                return answer(ctx, saved, args.panel, `Added ${added}.`);
            }, ctx.log),
    );
}

function registerBlockWrites(server: McpServer, ctx: ToolContext) {
    server.registerTool(
        'update_block',
        {
            title: 'Change a block',
            description: "Changes some settings of one block, keeping the rest. Only the block type's own fields apply.",
            inputSchema: { ...target, block: blockId, changes: BlockChangesSchema },
            annotations: WRITE,
        },
        (args) =>
            runTool(async () => {
                let panelId = '';
                const saved = await editDashboard(ctx, args, async (panels) => {
                    const found = findBlock(panels, args.block);

                    panelId = found.panel.id;

                    return replaceBlock(panels, args.block, await toChangedBlocks({ db: ctx.db, game: args.game }, found.block, args.changes));
                });

                return answer(ctx, saved, panelId, 'Changed the block.');
            }, ctx.log),
    );

    server.registerTool(
        'remove_block',
        {
            title: 'Remove a block',
            description: 'Removes one block from its panel.',
            inputSchema: { ...target, block: blockId },
            annotations: { ...WRITE, destructiveHint: true },
        },
        (args) =>
            runTool(async () => {
                let panelId = '';
                const saved = await editDashboard(ctx, args, (panels) => {
                    panelId = findBlock(panels, args.block).panel.id;

                    return removeBlock(panels, args.block);
                });

                return answer(ctx, saved, panelId, 'Removed the block.');
            }, ctx.log),
    );

    server.registerTool(
        'move_block',
        {
            title: 'Move a block',
            description: 'Moves a block to another place in its panel, or into another panel.',
            inputSchema: {
                ...target,
                block: blockId,
                panel: z.string().trim().min(1).max(64).optional().describe("The panel to move it to. Default: the block's own."),
                index: z.number().int().min(0).describe('Its new index in that panel, counted without the block itself (0 is the top).'),
            },
            annotations: WRITE,
        },
        (args) =>
            runTool(async () => {
                let panelId = '';
                const saved = await editDashboard(ctx, args, (panels) => {
                    panelId = args.panel ?? findBlock(panels, args.block).panel.id;

                    return moveBlock(panels, args.block, panelId, args.index);
                });

                return answer(ctx, saved, panelId, 'Moved the block.');
            }, ctx.log),
    );
}

export function registerDashboardTools(server: McpServer, ctx: ToolContext) {
    registerReads(server, ctx);
    registerPanelWrites(server, ctx);
    registerBlockWrites(server, ctx);
}
