/** The item ids each of our items may have in the exchange history, by our item id. */
export type ItemIdCandidates = Map<number, string[]>;

export interface NamedItem {
    id: number;
    name: string;
}

export interface BaseItemRow {
    metadata_id: string;
    name: string;
}

/**
 * Matches our items to the game's item ids by exact name. An item with no match gets no candidates, and so do two of our
 * items that share a name, since the name cannot tell them apart.
 */
export function toCandidates(items: NamedItem[], baseItems: BaseItemRow[]): ItemIdCandidates {
    const idsByName = new Map<string, string[]>();
    const uses = new Map<string, number>();

    for (const base of baseItems) idsByName.set(base.name, [...(idsByName.get(base.name) ?? []), base.metadata_id]);

    for (const item of items) uses.set(item.name, (uses.get(item.name) ?? 0) + 1);

    return new Map(items.map((item) => [item.id, uses.get(item.name) === 1 ? (idsByName.get(item.name) ?? []) : []]));
}

/**
 * The candidate to read in one file. Several bases can share a name (a currency and the quest item it is named after),
 * and only the tradeable one has markets. Null when none trades, or when several do and picking one would be a guess.
 */
export function pickTraded(candidates: string[], traded: ReadonlySet<string>): string | 'ambiguous' | null {
    if (candidates.length === 1) return candidates[0]!;

    const matches = candidates.filter((id) => traded.has(id));

    return matches.length > 1 ? 'ambiguous' : (matches[0] ?? null);
}
