import type { ListBlock, ListBlockData, PriceRow } from '@poelens/shared';
import { Change } from '@/components/economy/Change';
import { Badge } from '@/components/ui/badge';
import { useCategories } from '@/lib/economy/use-categories';
import { formatLiquidityWithUnit } from '@/lib/format';
import { MOVER_CHANGE_KEY, MOVER_WINDOW_LABEL, toListChips, toListTitle } from './block-format';
import { BlockMessage, BlockTitle } from './DataRow';
import { RankedRow } from './RankedRow';

function Rows({ rows, block, empty }: { rows: readonly PriceRow[]; block: ListBlock; empty: string }) {
    // A price ranking shows the day's change; a rise or fall shows the change it was ranked by.
    const window = block.rank === 'price' ? '24h' : block.window;

    if (rows.length === 0) return <p className="text-muted-foreground py-1 text-[13px]">{empty}</p>;

    return rows.map((row, index) => (
        <RankedRow key={row.item.id} row={row} place={index + 1} note={row.liquidity ? '· ' + formatLiquidityWithUnit(row.liquidity) : undefined}>
            <Change percent={row.change[MOVER_CHANGE_KEY[window]]} className="text-[13px]" />
            <span className="text-muted-foreground text-[11px]">{MOVER_WINDOW_LABEL[window]}</span>
        </RankedRow>
    ));
}

function SideBySide({ data, block }: { data: ListBlockData; block: ListBlock }) {
    const side = (title: string, rows: readonly PriceRow[]) => (
        <div className="flex min-w-0 flex-col">
            <span className="text-muted-foreground pt-1 pb-0.5 text-[11px] font-semibold tracking-[0.08em] uppercase">{title}</span>
            <Rows rows={rows} block={block} empty="None in this window" />
        </div>
    );

    return (
        <div className="grid grid-cols-1 gap-x-6 @min-[520px]:grid-cols-2">
            {side('Risers', data.rows)}
            {side('Fallers', data.fallers)}
        </div>
    );
}

/** A category or group ranked by value or by how far prices moved, with its filters as chips and how many passed them. */
export function ListBlockView({ block, data }: { block: ListBlock; data: ListBlockData | null | undefined }) {
    const categories = useCategories();
    const title = toListTitle(categories, block);
    const chips = toListChips(block);

    if (data === null) return <BlockMessage>{title}: no prices in this league</BlockMessage>;

    const shown = data ? data.rows.length + data.fallers.length : 0;

    return (
        <div>
            <BlockTitle>{title}</BlockTitle>
            {chips.length > 0 && (
                <ul aria-label="Filters" className="mb-1.5 flex flex-wrap gap-1.5">
                    {chips.map((chip) => (
                        <li key={chip}>
                            <Badge variant="outline" className="text-muted-foreground bg-background h-5 rounded-full px-2 text-[11px] font-medium">
                                {chip}
                            </Badge>
                        </li>
                    ))}
                </ul>
            )}
            {!data && <BlockMessage>Loading…</BlockMessage>}
            {data && block.rank === 'risers_and_fallers' && <SideBySide data={data} block={block} />}
            {data && block.rank !== 'risers_and_fallers' && <Rows rows={data.rows} block={block} empty="No items match" />}
            {data && data.total > shown && (
                <span className="text-muted-foreground mt-1 block text-xs">
                    Top {shown} of {data.total}
                </span>
            )}
        </div>
    );
}
