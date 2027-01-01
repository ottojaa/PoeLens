import { z } from 'zod';
import { toPathImageUrl } from '../images.js';
import type { ItemPicture } from '../store.js';
import { ParseError } from '../types.js';

/**
 * GGG's list of what can be traded in bulk, grouped, as its trade site reads it. The group ids are the names poe.ninja
 * gives its currency exchange categories, which is what makes this a list of candidates. poe.ninja has no such list.
 */
export const TRADE_STATIC_URL = 'https://www.pathofexile.com/api/trade2/data/static';

export interface TradeGroup {
    id: string;
    label: string | null;
    /** The names of the items in the group. */
    items: string[];
    /** GGG's picture of each item that has one. */
    pictures: ItemPicture[];
}

// Only what is read. Lists also hold separators, entries without a text. A picture that is not text costs only itself.
const TradeStaticSchema = z.object({
    result: z.array(
        z.object({
            id: z.string(),
            label: z.string().nullish(),
            entries: z.array(z.object({ text: z.string().nullish(), image: z.string().nullish().catch(null) })),
        }),
    ),
});

/** Throws `ParseError` when the body is not the expected shape. */
export function parseTradeGroups(body: string): TradeGroup[] {
    let json: unknown;

    try {
        json = JSON.parse(body);
    } catch {
        throw new ParseError('Response is not JSON: trade static data');
    }

    const parsed = TradeStaticSchema.safeParse(json);

    if (!parsed.success) throw new ParseError('Unexpected trade static data: ' + (parsed.error.issues[0]?.path.join('.') ?? ''));

    return parsed.data.result.map((group) => ({
        id: group.id,
        label: group.label?.trim() || null,
        items: group.entries.flatMap((entry) => entry.text || []),
        pictures: group.entries.flatMap(({ text, image }) => {
            const url = toPathImageUrl(image);

            return text && url ? { name: text, url } : [];
        }),
    }));
}

/** What a category id may look like: it goes into request URLs and the database, so anything else is refused. */
export function isCategoryId(id: string): boolean {
    return /^[A-Z][A-Za-z0-9]{1,39}$/.test(id);
}

/** GGG's own label, else the id in words: "SoulCores" is "Soul cores". */
export function toDiscoveredLabel(group: Pick<TradeGroup, 'id' | 'label'>): string {
    if (group.label) return group.label.slice(0, 60);

    const words = group.id.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();

    return words.charAt(0).toUpperCase() + words.slice(1);
}
