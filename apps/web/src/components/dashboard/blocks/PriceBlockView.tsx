import type { PriceBlock, PriceBlockData, PriceEntry } from '@poelens/shared';
import { BlockMessage, BlockTitle } from './DataRow';
import { PriceChart } from './PriceChart';
import { ItemCard, ItemRow, PairCard, PairRow } from './PriceRows';
import { toPriceView } from './price-view';

/** The kind of answer each item of a block needs: a chart, a rate in the quote, or a price in the panel's unit. */
function toWantedKind(block: PriceBlock): PriceEntry['kind'] {
    if (block.display === 'chart') return 'chart';

    return block.quote === null ? 'item' : 'pair';
}

function toEntryItemId(entry: PriceEntry): number {
    return entry.kind === 'pair' ? entry.a.id : entry.item.id;
}

/**
 * The block's answer, when it answers the block as it is now. While a changed block loads, the page keeps the previous
 * answer, which may be for other items or another display: that reads as loading rather than as the wrong prices.
 */
function toCurrentEntries(block: PriceBlock, data: PriceBlockData): (PriceEntry | null)[] | undefined {
    const kind = toWantedKind(block);
    const matches = (entry: PriceEntry | null, index: number) => entry === null || (entry.kind === kind && toEntryItemId(entry) === block.items[index]);

    return data.entries.length === block.items.length && data.entries.every(matches) ? data.entries : undefined;
}

function Entry({ block, entry }: { block: PriceBlock; entry: PriceEntry }) {
    if (entry.kind === 'chart') return <PriceChart data={entry} range={block.range} />;

    const view = toPriceView(block.display, entry);

    if (entry.kind === 'pair') return view === 'pair-card' ? <PairCard entry={entry} /> : <PairRow entry={entry} />;

    return view === 'item-card' ? <ItemCard entry={entry} /> : <ItemRow entry={entry} />;
}

/** Items as rows, cards or one chart each, in the panel's unit or priced in the block's quote, under the block's name when it has one. */
export function PriceBlockView({ block, data }: { block: PriceBlock; data: PriceBlockData | null | undefined }) {
    if (data === null) return <BlockMessage>{block.name || 'These items'}: no prices in this league</BlockMessage>;

    const entries = data && toCurrentEntries(block, data);

    return (
        <div className="flex flex-col gap-3">
            {block.name && <BlockTitle>{block.name}</BlockTitle>}
            {!entries && <BlockMessage>Loading…</BlockMessage>}
            {entries?.map((entry, index) =>
                entry ? (
                    <Entry key={block.items[index]} block={block} entry={entry} />
                ) : (
                    <BlockMessage key={block.items[index]}>An item that is no longer listed</BlockMessage>
                ),
            )}
        </div>
    );
}
