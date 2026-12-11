import type { PriceItemEntry, PricePairEntry } from '@poelens/shared';
import { Change } from '@/components/economy/Change';
import { ItemIcon } from '@/components/economy/ItemIcon';
import { Sparkline } from '@/components/economy/Sparkline';
import { Badge } from '@/components/ui/badge';
import { formatPrice } from '@/lib/format';
import { toPairName } from './block-format';
import { BlockMessage, ItemLink } from './DataRow';
import { UnitMark } from './UnitMark';

function LowConfidence() {
    return (
        <Badge variant="outline" className="text-warning border-warning/50 w-fit" title="Few listings or little trading: the price may be unreliable">
            low
        </Badge>
    );
}

/** One item in the panel's unit: icon, name and price, with a trend line once the panel is wide enough. */
export function ItemRow({ entry }: { entry: PriceItemEntry }) {
    const { item, row } = entry;

    if (row === null) return <BlockMessage>{item.name}: no price in this league</BlockMessage>;

    // In a panel too narrow to hold the price beside the change, the change takes a line of its own.
    return (
        <ItemLink item={item} className="flex items-center gap-2.5 @max-[220px]:flex-wrap @max-[220px]:gap-y-0.5">
            <ItemIcon item={item} size="xs" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 @max-[220px]:basis-[calc(100%-2.375rem)]">
                <span className="text-muted-foreground truncate text-[13px]">{item.name}</span>
                <span className="flex items-center gap-1.5 text-[15px] font-semibold whitespace-nowrap">
                    {formatPrice(row.price)}
                    <UnitMark unit={row.unit} />
                    {row.lowConfidence && <LowConfidence />}
                </span>
            </span>
            <span className="hidden shrink-0 @min-[320px]:block">
                <Sparkline points={row.sparkline} change={row.change.d7} width={64} height={24} />
            </span>
            <Change percent={row.change.h24} className="min-w-[58px] shrink-0 text-right text-[13px] @max-[220px]:ml-auto" />
        </ItemLink>
    );
}

/** One item as a card: a larger price over a wider trend line. */
export function ItemCard({ entry }: { entry: PriceItemEntry }) {
    const { item, row } = entry;

    if (row === null) return <BlockMessage>{item.name}: no price in this league</BlockMessage>;

    return (
        <ItemLink item={item} className="flex flex-col gap-2">
            <span className="flex items-center gap-2.5">
                <ItemIcon item={item} size="xs" />
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-[13px]">{item.name}</span>
                {row.lowConfidence && <LowConfidence />}
                <Change percent={row.change.h24} className="text-[13px]" />
            </span>
            <span className="flex flex-col items-stretch gap-1.5 @min-[320px]:flex-row @min-[320px]:items-end @min-[320px]:justify-between">
                <span className="flex items-center gap-1.5 text-2xl leading-tight font-bold tracking-tight whitespace-nowrap">
                    {formatPrice(row.price)}
                    <UnitMark unit={row.unit} />
                </span>
                <span className="hidden @min-[320px]:block">
                    <Sparkline points={row.sparkline} change={row.change.d7} width={140} height={34} />
                </span>
            </span>
        </ItemLink>
    );
}

/** `[A] = [B]`, with the amounts below the icons: "1" under A, what one A buys under B. */
function Figure({ entry }: { entry: PricePairEntry }) {
    return (
        <span className="grid shrink-0 grid-cols-[auto_auto_auto] items-center justify-items-center gap-x-1.5 gap-y-0.5">
            <ItemIcon item={entry.a} size="xs" />
            <span aria-hidden="true" className="text-muted-foreground text-sm">
                =
            </span>
            <ItemIcon item={entry.b} size="xs" />
            <span className="text-muted-foreground text-xs font-semibold">1</span>
            <span />
            <span className="text-xs font-semibold whitespace-nowrap">{entry.price === null ? '—' : formatPrice(entry.price)}</span>
        </span>
    );
}

/**
 * One item priced in another: how many B one A buys, named "A in B", with its 24 hour change and, in a wide panel, a
 * week's trend. The name wraps to a second line rather than being cut. In a narrow panel the name moves under the
 * figure and the change, so it keeps a full line; where even the figure and the change do not fit side by side, the
 * change takes a line of its own.
 */
export function PairRow({ entry }: { entry: PricePairEntry }) {
    const name = toPairName(entry.a, entry.b);

    return (
        <ItemLink item={entry.a} className="flex items-center gap-x-3 @max-[260px]:flex-wrap @max-[260px]:gap-y-1">
            <Figure entry={entry} />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5 @max-[260px]:order-last @max-[260px]:basis-full">
                <span className="text-muted-foreground line-clamp-2 text-[13px] leading-snug">{name}</span>
                {entry.lowConfidence && <LowConfidence />}
            </span>
            <span className="hidden shrink-0 @min-[360px]:block">
                <Sparkline points={entry.sparkline} change={entry.h24} width={64} height={24} />
            </span>
            <Change percent={entry.h24} className="min-w-[58px] shrink-0 text-right text-[13px] @max-[260px]:ml-auto @max-[260px]:min-w-0" />
        </ItemLink>
    );
}

/**
 * One item priced in another as a card: "A in B" over a large figure, what one A buys followed by B's icon, beside a
 * wider trend line. The name and the change share the top line, as an item's card does.
 */
export function PairCard({ entry }: { entry: PricePairEntry }) {
    const name = toPairName(entry.a, entry.b);

    return (
        <ItemLink item={entry.a} className="flex flex-col gap-2">
            <span className="flex items-center gap-2.5">
                <ItemIcon item={entry.a} size="xs" />
                <span className="text-muted-foreground min-w-0 flex-1 truncate text-[13px]" title={name}>
                    {name}
                </span>
                {entry.lowConfidence && <LowConfidence />}
                <Change percent={entry.h24} className="text-[13px]" />
            </span>
            <span className="flex flex-col items-stretch gap-1.5 @min-[320px]:flex-row @min-[320px]:items-end @min-[320px]:justify-between">
                <span className="flex items-center gap-1.5 text-2xl leading-tight font-bold tracking-tight whitespace-nowrap">
                    {entry.price === null ? '—' : formatPrice(entry.price)}
                    <ItemIcon item={entry.b} size="xs" />
                </span>
                <span className="hidden @min-[320px]:block">
                    <Sparkline points={entry.sparkline} change={entry.h24} width={140} height={34} />
                </span>
            </span>
        </ItemLink>
    );
}
