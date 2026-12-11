import type { Block } from './blocks.js';
import type { GridRect } from './grid.js';

/** How many grid rows each item of a Price block takes, by display. */
const PRICE_ROWS = { row: 2, card: 3, chart: 4 } as const;

/**
 * How big a panel is when a block is its first: wide enough for the block's layout, and as tall as its rows. A list's
 * height follows its row count, so a short list does not leave an empty panel.
 */
export function toNewPanelSize(block: Block): Pick<GridRect, 'w' | 'h'> {
    switch (block.type) {
        case 'list':
            return block.rank === 'risers_and_fallers' ? { w: 6, h: 5 + Math.min(block.limit, 20) } : { w: 4, h: 4 + Math.min(block.limit, 20) };
        case 'price':
            return { w: 4, h: 2 + PRICE_ROWS[block.display] * Math.min(block.items.length, 8) };
        case 'text':
            return { w: 3, h: 6 };
        case 'heading':
            return { w: 4, h: 3 };
    }
}
