import { HISTORY_RANGES, MAX_BLOCK_NAME, MAX_PRICE_ITEMS, PRICE_DISPLAYS, type ItemRef, type PriceBlock, type PriceDisplay } from '@poelens/shared';
import { ArrowLeftRight, ChevronDown, Plus, X } from 'lucide-react';
import { useRef } from 'react';
import { ItemIcon } from '@/components/economy/ItemIcon';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { useLatest } from '@/lib/api/prices';
import { UNIT_ITEM_NAME, toPanelUnit, toUnitName } from '@/lib/dashboard/panel-unit';
import { useEconomyContext } from '@/lib/economy/use-economy-context';
import { formatPrice } from '@/lib/format';
import { toPairName } from '../blocks/block-format';
import { Field } from '../edit/SettingsFields';
import { toSearchOpenerId, useEditor } from './editor-context';
import type { SettingsProps } from './BlockSettings';
import { useFocusRequest } from './use-block-actions';

const DISPLAY_LABEL: Record<PriceDisplay, string> = { row: 'Rows', card: 'Cards', chart: 'Chart' };
const RANGE_SHORT = { '24h': '24 h', '7d': '7 days', '30d': '30 days', league: 'League' } as const;

/** The items a block names (and its quote), with their latest price in the panel's unit, for its chips and help line. */
function useBlockItems(block: PriceBlock, unit: ReturnType<typeof toPanelUnit>) {
    const { scope } = useEconomyContext();
    const ids = block.quote === null ? block.items : [...block.items, block.quote];
    const rows = useLatest({ ...scope, unit }, ids).data?.rows;
    const byId = new Map(rows?.map((row) => [row.item.id, row]));
    const toRef = (id: number): Pick<ItemRef, 'name' | 'icon'> => byId.get(id)?.item ?? { name: 'Item ' + id, icon: null };

    return { byId, toRef };
}

/** One line under "Priced in": what one item is worth, or what all of them are priced in. */
function PriceHelp({ block, unit, items }: { block: PriceBlock; unit: ReturnType<typeof toPanelUnit>; items: ReturnType<typeof useBlockItems> }) {
    const { data } = useEditor();
    const [only] = block.items;

    if (block.items.length > 1 || only === undefined) {
        const quote = block.quote === null ? toUnitName(unit) : items.toRef(block.quote).name;

        return <span className="text-muted-foreground text-xs">Every item in this block is priced in {quote}.</span>;
    }

    const answer = data?.[block.id];
    const pair = answer?.type === 'price' ? answer.entries[0] : undefined;
    const row = items.byId.get(only);

    if (block.quote !== null && pair?.kind === 'pair' && pair.price !== null && pair.a.id === only && pair.b.id === block.quote)
        return (
            <span className="text-muted-foreground text-xs">
                1 <b className="text-foreground">{pair.a.name}</b> = <b className="text-foreground">{formatPrice(pair.price) + ' ' + pair.b.name}</b>
            </span>
        );

    if (block.quote !== null || !row) return null;

    return (
        <span className="text-muted-foreground text-xs">
            1 <b className="text-foreground">{row.item.name}</b> = <b className="text-foreground">{formatPrice(row.price) + ' ' + UNIT_ITEM_NAME[row.unit]}</b>
        </span>
    );
}

/** A Price block's settings: its items, how they show, what they are priced in, the chart's range and a label. */
export function PriceSettings({ block, panel, patch }: SettingsProps<PriceBlock>) {
    const { headerUnit, setPopover } = useEditor();
    const unit = toPanelUnit(panel, headerUnit);
    const items = useBlockItems(block, unit);
    const [only] = block.items;
    const canSwap = block.items.length === 1 && block.quote !== null && only !== undefined;
    const quoteName = block.quote === null ? toUnitName(unit) : items.toRef(block.quote).name;
    const fallbackName = block.quote !== null && only !== undefined ? toPairName(items.toRef(only), items.toRef(block.quote)) : 'Prices';
    const addItems = useRef<HTMLButtonElement>(null);
    const pricedIn = useRef<HTMLButtonElement>(null);

    // Leaving the item search with Escape comes back to the button that opened it.
    useFocusRequest(toSearchOpenerId('extend', block.id), () => addItems.current?.focus());
    useFocusRequest(toSearchOpenerId('quote', block.id), () => pricedIn.current?.focus());

    return (
        <>
            <Field label="Items">
                <ul className="flex flex-wrap gap-1.5">
                    {block.items.map((id) => (
                        <li key={id} className="bg-secondary flex items-center gap-1.5 rounded-full py-0.5 pr-1 pl-0.5 text-xs font-semibold">
                            <ItemIcon item={items.toRef(id)} size="xs" />
                            <span className="max-w-36 truncate">{items.toRef(id).name}</span>
                            <button
                                type="button"
                                aria-label={'Remove ' + items.toRef(id).name}
                                disabled={block.items.length === 1}
                                onClick={() => patch({ items: block.items.filter((other) => other !== id) })}
                                className="text-muted-foreground hover:text-foreground disabled:opacity-40"
                            >
                                <X aria-hidden="true" className="size-3" />
                            </button>
                        </li>
                    ))}
                    <li>
                        <Button
                            ref={addItems}
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1 rounded-full px-2.5 text-xs"
                            disabled={block.items.length >= MAX_PRICE_ITEMS}
                            onClick={() => setPopover({ kind: 'search', anchorId: block.id, purpose: { type: 'extend', blockId: block.id } })}
                        >
                            <Plus aria-hidden="true" className="size-3" />
                            Add items
                        </Button>
                    </li>
                </ul>
            </Field>
            <Field label="Show as">
                <Segmented
                    label="Show as"
                    value={block.display}
                    options={PRICE_DISPLAYS.map((value) => ({ value, label: DISPLAY_LABEL[value] }))}
                    onChange={(display) => patch({ display })}
                />
            </Field>
            <Field label="Priced in">
                <div className="flex gap-1.5">
                    <Button
                        ref={pricedIn}
                        type="button"
                        variant="outline"
                        className="min-w-0 flex-1 justify-between font-normal"
                        onClick={() => setPopover({ kind: 'search', anchorId: block.id, purpose: { type: 'quote', blockId: block.id } })}
                    >
                        <span className="truncate">
                            {quoteName}
                            {block.quote === null && <span className="text-muted-foreground"> · panel currency</span>}
                        </span>
                        <ChevronDown aria-hidden="true" className="text-muted-foreground" />
                    </Button>
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        aria-label="Swap the two sides"
                        title={canSwap ? 'Swap the two sides' : 'Pick an item to price in first (one item only)'}
                        disabled={!canSwap}
                        onClick={() => canSwap && patch({ items: [block.quote as number], quote: only })}
                    >
                        <ArrowLeftRight aria-hidden="true" />
                    </Button>
                </div>
                <PriceHelp block={block} unit={unit} items={items} />
                {block.quote !== null && (
                    <button type="button" className="text-primary self-start text-xs font-semibold hover:underline" onClick={() => patch({ quote: null })}>
                        Use the panel's currency ({toUnitName(unit)})
                    </button>
                )}
            </Field>
            {block.display === 'chart' && (
                <Field label="Range">
                    <Segmented
                        label="Range"
                        value={block.range}
                        options={HISTORY_RANGES.map((value) => ({ value, label: RANGE_SHORT[value] }))}
                        onChange={(range) => patch({ range })}
                        className="[&_button]:px-1.5 [&_button]:text-xs"
                    />
                </Field>
            )}
            <Field label="Label (optional)" htmlFor={'name-' + block.id}>
                <Input
                    id={'name-' + block.id}
                    value={block.name ?? ''}
                    maxLength={MAX_BLOCK_NAME}
                    placeholder={fallbackName}
                    onChange={(event) => patch({ name: event.target.value || undefined })}
                />
            </Field>
        </>
    );
}
