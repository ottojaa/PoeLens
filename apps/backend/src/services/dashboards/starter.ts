import type { Block, Game, Panel } from '@poelens/shared';
import type { Kysely } from 'kysely';
import type { Database } from '../../db/schema.js';

export const STARTER_NAME = 'Trading';

/** The Useful links panel's lines, one text block each. */
const USEFUL_LINKS = [
    '### Links',
    '- [poe2db](https://poe2db.tw): bases and mods',
    '- [maxroll](https://maxroll.gg/poe2): build planner',
    '- [Trade site](https://www.pathofexile.com/trade2): search and whisper',
    '- [poe.ninja](https://poe.ninja): builds',
];

/** One item priced in another, as a Price block of one item. */
function toRate(id: string, item: number, quote: number): Block {
    return { id, v: 1, type: 'price', items: [item], quote, display: 'row', range: '7d' };
}

/** The ids of items by exact name in a game; a name the catalog doesn't have is absent. */
export async function loadItemIdsByName(db: Kysely<Database>, game: Game, names: readonly string[]): Promise<Map<string, number>> {
    const rows = await db
        .selectFrom('items')
        .select(['id', 'name'])
        .where('game', '=', game)
        .where('name', 'in', [...names])
        .orderBy('id')
        .execute();
    const ids = new Map<string, number>();

    for (const row of rows) if (!ids.has(row.name)) ids.set(row.name, row.id);

    return ids;
}

function toRatesBlocks(ids: ReadonlyMap<string, number>): Block[] {
    const id = (name: string) => ids.get(name);
    const divine = id('Divine Orb');
    const exalted = id('Exalted Orb');
    const chaos = id('Chaos Orb');
    const annulment = id('Orb of Annulment');
    const perfectChaos = id('Perfect Chaos Orb');
    const blocks: (Block | null)[] = [
        divine && exalted ? toRate('rate-div-ex', divine, exalted) : null,
        divine && chaos ? toRate('rate-div-chaos', divine, chaos) : null,
        annulment && exalted ? toRate('rate-ann-ex', annulment, exalted) : null,
        perfectChaos ? { id: 'item-perfect-chaos', v: 1, type: 'price', items: [perfectChaos], quote: null, display: 'row', range: '7d' } : null,
        { id: 'rates-note', v: 1, type: 'text', markdown: 'Sell Perfect Chaos Orbs above your target price.' },
    ];

    return blocks.filter((block) => block !== null);
}

/** The names `buildRatesPanel` looks up. */
export const RATES_ITEM_NAMES = ['Divine Orb', 'Exalted Orb', 'Chaos Orb', 'Orb of Annulment', 'Perfect Chaos Orb'] as const;

/** The Currency rates panel; a rate or item whose currency the catalog lacks is left out. */
export function buildRatesPanel(ids: ReadonlyMap<string, number>): Panel {
    return { id: 'rates', title: 'Currency rates', x: 0, y: 0, w: 4, h: 10, hideOnPhone: false, unit: 'exalted', blocks: toRatesBlocks(ids) };
}

/** The Useful links panel: lines of text with the sites a player keeps open. */
export function buildLinksPanel(): Panel {
    return {
        id: 'links',
        title: 'Useful links',
        x: 4,
        y: 0,
        w: 3,
        h: 9,
        hideOnPhone: false,
        unit: null,
        blocks: USEFUL_LINKS.map((markdown, index): Block => ({ id: 'links-' + index, v: 1, type: 'text', markdown })),
    };
}

/** What a user sees until they first save: Currency rates and Useful links, for games that have a catalog to build them from. */
export async function buildStarterPanels(db: Kysely<Database>, game: Game): Promise<Panel[]> {
    if (game !== 'poe2') return [];

    return [buildRatesPanel(await loadItemIdsByName(db, game, RATES_ITEM_NAMES)), buildLinksPanel()];
}
