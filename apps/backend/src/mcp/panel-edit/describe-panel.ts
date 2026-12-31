import { toScopeLabel, type Block, type Category, type Game, type Panel } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';
import { loadCategories } from '../../services/categories/index.js';

/** The names of the items blocks point at, by id. */
async function loadItemNames(db: Kysely<Database>, blocks: readonly Block[]): Promise<Map<number, string>> {
    const ids = [...new Set(blocks.flatMap((block) => (block.type === 'price' ? [...block.items, ...(block.quote === null ? [] : [block.quote])] : [])))];

    if (!ids.length) return new Map();

    const rows = await db.selectFrom('items').select(['id', 'name']).where('id', 'in', ids).execute();

    return new Map(rows.map((row) => [row.id, row.name]));
}

function describeBlock(block: Block, categories: readonly Category[], names: Map<number, string>): string {
    const label = block.type === 'price' || block.type === 'list' ? (block.name ? ` named "${block.name}"` : '') : '';

    switch (block.type) {
        case 'price': {
            const items = block.items.map((id) => names.get(id) ?? 'item ' + id).join(', ');
            const quote = block.quote === null ? 'in the panel’s unit' : 'in ' + (names.get(block.quote) ?? 'item ' + block.quote);
            const chart = block.display === 'chart' ? ` over ${block.range}` : '';

            return `Price${label}: ${items}, ${quote}, as ${block.display}${chart}`;
        }

        case 'list': {
            const rank = block.rank === 'price' ? 'by price' : `${block.rank.replace(/_/g, ' ')} over ${block.window}`;

            return `List${label}: ${toScopeLabel(categories, block.scope)}, ${rank}, top ${block.limit}`;
        }

        case 'text':
            return `Text: ${block.markdown || '(empty line)'}`;
        case 'heading':
            return block.text ? `Heading: ${block.text}` : 'Divider';
    }
}

/** A panel's blocks, one line each with its id, in the words a model reads them back in. */
export async function describePanelBlocks(db: Kysely<Database>, game: Game, panel: Pick<Panel, 'blocks'>): Promise<string[]> {
    if (!panel.blocks.length) return ['(no blocks yet)'];

    const [names, categories] = await Promise.all([loadItemNames(db, panel.blocks), loadCategories(db, game)]);

    return panel.blocks.map((block, index) => `${index}. [block ${block.id}] ${describeBlock(block, categories, names)}`);
}

/** "2 Price blocks", "a Text block and a Heading": what a list of blocks is, for a step or an answer. */
export function countBlocks(blocks: readonly { type: string }[]): string {
    const counts = new Map<string, number>();

    for (const block of blocks) counts.set(block.type, (counts.get(block.type) ?? 0) + 1);

    const parts = [...counts].map(([type, count]) => {
        const name = type.charAt(0).toUpperCase() + type.slice(1);

        return count === 1 ? `a ${name} block` : `${count} ${name} blocks`;
    });

    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1) : (parts[0] ?? 'no blocks');
}
