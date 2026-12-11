import { MAX_BLOCKS, MAX_PANEL_ROWS, MAX_PANELS, place, type Block, type Panel } from '@poelens/shared';
import { randomUUID } from 'node:crypto';
import { ToolError } from '../errors.js';

// Edits of a dashboard's panels as pure functions: each returns new panels and leaves its input alone, and refuses
// (with a message for the model) what the dashboard's caps or ids do not allow.

/** Grid rows a block takes, roughly: enough that a new panel shows what it was made with. */
const PRICE_ROWS = { row: 2, card: 3, chart: 4 } as const;

function toRows(block: Block): number {
    if (block.type === 'price') return PRICE_ROWS[block.display] * block.items.length;

    if (block.type === 'list') return 2 + block.limit;

    return 1;
}

/** The size of a new panel: a third of the grid, as tall as its blocks (half again for risers and fallers side by side). */
export function toPanelSize(blocks: readonly Block[]): Pick<Panel, 'w' | 'h'> {
    const wide = blocks.some((block) => block.type === 'list' && block.rank === 'risers_and_fallers');
    const rows = blocks.reduce((total, block) => total + toRows(block), 0);

    return { w: wide ? 6 : 4, h: Math.min(MAX_PANEL_ROWS, Math.max(6, 3 + rows)) };
}

export function findPanel(panels: readonly Panel[], panelId: string): Panel {
    const panel = panels.find((candidate) => candidate.id === panelId);

    if (panel) return panel;

    const known = panels.map((candidate) => `"${candidate.title || 'Untitled'}" (${candidate.id})`).join(', ');

    throw new ToolError(`No panel "${panelId}" on this dashboard. ` + (known ? 'Its panels: ' + known + '.' : 'It has no panels.'));
}

export function findBlock(panels: readonly Panel[], blockId: string): { panel: Panel; index: number; block: Block } {
    for (const panel of panels) {
        const index = panel.blocks.findIndex((block) => block.id === blockId);
        const block = panel.blocks[index];

        if (block) return { panel, index, block };
    }

    throw new ToolError(`No block "${blockId}" here: read the panel again for its block ids.`);
}

function assertRoom(panel: Panel, adding: number): void {
    if (panel.blocks.length + adding <= MAX_BLOCKS) return;

    throw new ToolError(`A panel holds at most ${MAX_BLOCKS} blocks and this one has ${panel.blocks.length}. Nothing was changed.`);
}

function withBlocks(panels: readonly Panel[], panelId: string, blocks: Block[]): Panel[] {
    return panels.map((panel) => (panel.id === panelId ? { ...panel, blocks } : panel));
}

function clampIndex(index: number | undefined, length: number): number {
    return index === undefined ? length : Math.max(0, Math.min(index, length));
}

/** Puts blocks into a panel before `index` (at the end without one). */
export function insertBlocks(panels: readonly Panel[], panelId: string, blocks: readonly Block[], index?: number): Panel[] {
    const panel = findPanel(panels, panelId);

    assertRoom(panel, blocks.length);

    const at = clampIndex(index, panel.blocks.length);

    return withBlocks(panels, panel.id, [...panel.blocks.slice(0, at), ...blocks, ...panel.blocks.slice(at)]);
}

/** Puts blocks where one block was (a change that turned one line of text into several). */
export function replaceBlock(panels: readonly Panel[], blockId: string, blocks: readonly Block[]): Panel[] {
    const { panel, index } = findBlock(panels, blockId);

    assertRoom(panel, blocks.length - 1);

    return withBlocks(panels, panel.id, [...panel.blocks.slice(0, index), ...blocks, ...panel.blocks.slice(index + 1)]);
}

export function removeBlock(panels: readonly Panel[], blockId: string): Panel[] {
    const { panel } = findBlock(panels, blockId);

    return withBlocks(
        panels,
        panel.id,
        panel.blocks.filter((block) => block.id !== blockId),
    );
}

/** Moves a block to `index` of a panel, its own or another; `index` counts the panel's blocks without the one moved. */
export function moveBlock(panels: readonly Panel[], blockId: string, panelId: string, index: number): Panel[] {
    const from = findBlock(panels, blockId);
    const to = findPanel(panels, panelId);

    if (to.id !== from.panel.id) assertRoom(to, 1);

    const without = removeBlock(panels, blockId);
    const target = findPanel(without, to.id);
    const at = clampIndex(index, target.blocks.length);

    return withBlocks(without, target.id, [...target.blocks.slice(0, at), from.block, ...target.blocks.slice(at)]);
}

/** A new panel below the others, sized for its blocks. */
export function addPanel(panels: readonly Panel[], title: string, blocks: readonly Block[]): { panels: Panel[]; panel: Panel } {
    if (panels.length >= MAX_PANELS) throw new ToolError(`A dashboard holds at most ${MAX_PANELS} panels and this one is full. Nothing was changed.`);

    if (blocks.length > MAX_BLOCKS) throw new ToolError(`A panel holds at most ${MAX_BLOCKS} blocks. Nothing was changed.`);

    const panel: Panel = { id: randomUUID(), title, ...place(panels, toPanelSize(blocks)), hideOnPhone: false, unit: null, blocks: [...blocks] };

    return { panels: [...panels, panel], panel };
}
