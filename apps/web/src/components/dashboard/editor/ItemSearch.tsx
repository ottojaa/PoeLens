import type { ItemRef, UnitChoice } from '@poelens/shared';
import { Search, X } from 'lucide-react';
import { useState, type KeyboardEvent, type ReactNode } from 'react';
import { ItemIcon } from '@/components/economy/ItemIcon';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { SEARCH_MIN_LENGTH, useCurrencyRows, useLatest, usePriceSearch } from '@/lib/api/prices';
import { toCategoryLabel } from '@/lib/economy/category-label';
import { GAME, useEconomyContext } from '@/lib/economy/use-economy-context';
import { formatPrice } from '@/lib/format';
import { useDebouncedValue } from '@/lib/use-debounced';
import { cn } from '@/lib/utils';
import { UnitMark } from '../blocks/UnitMark';

/** How many Currency items are suggested before anything is typed. */
const SUGGESTIONS = 8;

/** The items matching what is typed, or the Currency items before two letters are; and each one's price in the panel's unit. */
function useResults(text: string, unit: UnitChoice) {
    const { scope } = useEconomyContext();
    const query = useDebouncedValue(text.trim(), 200);
    const searching = query.length >= SEARCH_MIN_LENGTH;
    const search = usePriceSearch(scope.game, searching ? query : '');
    const currency = useCurrencyRows(scope);
    const items: ItemRef[] = searching
        ? (search.data?.results.map((result) => result.item) ?? [])
        : (currency.data?.rows.slice(0, SUGGESTIONS).map((row) => row.item) ?? []);
    const latest = useLatest(
        { ...scope, unit },
        items.map((item) => item.id),
    ).data;
    const prices = new Map(latest?.rows.map((row) => [row.item.id, row]));

    return { items, prices, searching, failed: search.isError, empty: searching && search.data !== undefined && items.length === 0 };
}

export interface ItemSearchProps {
    title: string;
    /** Several items are ticked and added at once, or one is picked. */
    mode: 'multi' | 'single';
    /** Items already in the block: not offered again. */
    exclude: readonly number[];
    unit: UnitChoice;
    /** The line at the foot of a multi search, e.g. what the items will be priced in. */
    footnote?: string;
    /** A single search's first choice, which picks no item (null), e.g. "the panel's currency". */
    noneLabel?: string;
    /** The most items a multi search can tick. */
    limit?: number;
    onAdd?: (items: number[]) => void;
    onPick?: (item: number | null) => void;
    onClose: () => void;
}

/** The item search of a Price block: tick as many items as wanted and add them in one go, or pick the one to price in. */
export function ItemSearch({ title, mode, exclude, unit, footnote, noneLabel, limit = Infinity, onAdd, onPick, onClose }: ItemSearchProps) {
    const [text, setText] = useState('');
    const [ticked, setTicked] = useState<ItemRef[]>([]);
    const [highlight, setHighlight] = useState(noneLabel ? -1 : 0);
    const { items, prices, searching, failed, empty } = useResults(text, unit);
    const offered = items.filter((item) => !exclude.includes(item.id));
    const first = noneLabel ? -1 : 0;

    const toggle = (item: ItemRef) =>
        setTicked((current) => {
            if (current.some((other) => other.id === item.id)) return current.filter((other) => other.id !== item.id);

            return current.length < limit ? [...current, item] : current;
        });
    const add = () => onAdd?.(ticked.map((item) => item.id));

    const choose = (index: number) => {
        if (index === -1) return onPick?.(null);

        const item = offered[index];

        if (!item) return;

        if (mode === 'single') return onPick?.(item.id);

        toggle(item);
    };

    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            setHighlight((current) => Math.max(first, Math.min(offered.length - 1, current + (event.key === 'ArrowDown' ? 1 : -1))));

            return;
        }

        if (event.key !== 'Enter') return;

        event.preventDefault();

        if (mode === 'multi' && (event.metaKey || event.ctrlKey)) return add();

        choose(highlight);
    };

    return (
        <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-2">
                <p className="flex-1 text-sm font-semibold">
                    {title}
                    <span className="text-muted-foreground font-normal">{mode === 'multi' ? ' · tick as many as you like' : ' any item'}</span>
                </p>
                <Button type="button" variant="ghost" size="icon" className="text-muted-foreground size-6" aria-label="Close" onClick={onClose}>
                    <X aria-hidden="true" />
                </Button>
            </div>
            <div className="relative">
                <Search aria-hidden="true" className="text-muted-foreground absolute top-1/2 left-3 size-4 -translate-y-1/2" />
                <Input
                    autoFocus
                    aria-label={mode === 'multi' ? 'Search items' : 'Search an item to price in'}
                    placeholder={mode === 'multi' ? 'Search items…' : 'Search an item to price in…'}
                    value={text}
                    onChange={(event) => {
                        setText(event.target.value);
                        setHighlight(first === -1 && event.target.value === '' ? -1 : 0);
                    }}
                    onKeyDown={onKeyDown}
                    className="pl-9"
                />
            </div>
            {ticked.length > 0 && (
                <ul aria-label="Ticked" className="flex flex-wrap gap-1.5">
                    {ticked.map((item) => (
                        <li key={item.id} className="bg-secondary flex items-center gap-1.5 rounded-full py-0.5 pr-1 pl-2 text-xs font-semibold">
                            {item.name}
                            <button
                                type="button"
                                aria-label={'Untick ' + item.name}
                                onClick={() => toggle(item)}
                                className="text-muted-foreground hover:text-foreground"
                            >
                                <X aria-hidden="true" className="size-3" />
                            </button>
                        </li>
                    ))}
                </ul>
            )}
            {failed && <p className="text-destructive text-sm">Search failed. Try again.</p>}
            {empty && <p className="text-muted-foreground text-sm">No item matches “{text.trim()}”.</p>}
            <ul role="listbox" aria-label="Items" aria-multiselectable={mode === 'multi'} className="-mx-1 flex max-h-72 flex-col overflow-y-auto">
                {noneLabel && (
                    <Option highlighted={highlight === -1} onChoose={() => choose(-1)}>
                        <span className="text-sm font-semibold">{noneLabel}</span>
                    </Option>
                )}
                <li role="presentation" className="text-muted-foreground px-1 pt-1.5 pb-1 text-[11px] font-semibold tracking-[0.08em] uppercase">
                    {searching ? 'Results' : 'Currency'}
                </li>
                {offered.map((item, index) => {
                    const row = prices.get(item.id);
                    const isTicked = ticked.some((other) => other.id === item.id);

                    return (
                        <Option
                            key={item.id}
                            highlighted={highlight === index}
                            selected={mode === 'multi' ? isTicked : undefined}
                            onChoose={() => choose(index)}
                        >
                            {mode === 'multi' && <Checkbox tabIndex={-1} aria-hidden="true" checked={isTicked} className="pointer-events-none" />}
                            <ItemIcon item={item} size="xs" />
                            <span className="flex min-w-0 flex-1 flex-col">
                                <span className="truncate text-sm font-semibold">{item.name}</span>
                                <span className="text-muted-foreground truncate text-xs">{item.baseType ?? toCategoryLabel(GAME, item.category)}</span>
                            </span>
                            {row && (
                                <span className="flex shrink-0 items-center gap-1 text-xs font-semibold">
                                    {formatPrice(row.price)}
                                    <UnitMark unit={row.unit} />
                                </span>
                            )}
                        </Option>
                    );
                })}
            </ul>
            {mode === 'multi' && (
                <div className="flex items-center gap-3 border-t pt-2.5">
                    <span className="text-muted-foreground flex-1 text-xs leading-snug">{footnote}</span>
                    <Button type="button" size="sm" disabled={ticked.length === 0} onClick={add}>
                        {ticked.length === 0 ? 'Add items' : ticked.length === 1 ? 'Add 1 item' : 'Add ' + ticked.length + ' items'}
                    </Button>
                </div>
            )}
            {mode === 'single' && <p className="text-muted-foreground border-t pt-2 text-[11px]">Enter to pick · Esc to go back</p>}
        </div>
    );
}

function Option({ highlighted, selected, onChoose, children }: { highlighted: boolean; selected?: boolean; onChoose: () => void; children: ReactNode }) {
    return (
        <li
            role="option"
            aria-selected={selected ?? highlighted}
            onMouseDown={(event) => event.preventDefault()}
            onClick={onChoose}
            ref={(element) => {
                if (highlighted) element?.scrollIntoView({ block: 'nearest' });
            }}
            className={cn('hover:bg-accent flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5', highlighted && 'bg-accent')}
        >
            {children}
        </li>
    );
}
