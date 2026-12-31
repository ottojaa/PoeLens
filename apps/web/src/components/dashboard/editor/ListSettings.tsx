import {
    LIST_RANKS,
    MAX_BLOCK_NAME,
    MAX_LIST_ROWS,
    MAX_MIN_VALUE,
    MAX_MIN_LIQUIDITY,
    MOVER_WINDOWS,
    type Category,
    type ListBlock,
    type ListRank,
    type Scope,
} from '@poelens/shared';
import { Minus, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Segmented } from '@/components/ui/segmented';
import { toFixedUnit, toPanelUnit } from '@/lib/dashboard/panel-unit';
import { useCategories } from '@/lib/economy/use-categories';
import { GAME } from '@/lib/economy/use-economy-context';
import { MOVER_WINDOW_LABEL, toListTitle } from '../blocks/block-format';
import { UnitMark } from '../blocks/UnitMark';
import { ChoiceMenu, Field, NumberField } from '../edit/SettingsFields';
import { useEditor } from './editor-context';
import type { SettingsProps } from './BlockSettings';

const RANK_LABEL: Record<ListRank, string> = { price: 'Price', risers: '▲ Risers', fallers: '▼ Fallers', risers_and_fallers: 'Both' };

const GROUP_LABEL = { all: 'All categories', economy: 'Economy', uniques: 'Uniques' } as const;

/** A scope as one choice: a group, or a single category. A scope of several categories (an older block's) is its own choice. */
function toScopeChoice(scope: Scope): string {
    if ('group' in scope) return 'group:' + scope.group;

    return scope.categories.length === 1 ? 'category:' + scope.categories[0] : 'several';
}

function fromScopeChoice(choice: string, current: Scope): Scope {
    const [kind, value] = choice.split(':');

    if (kind === 'group' && (value === 'all' || value === 'economy' || value === 'uniques')) return { group: value };

    return kind === 'category' && value ? { categories: [value] } : current;
}

function scopeOptions(categories: readonly Category[], scope: Scope) {
    const options = [
        ...Object.entries(GROUP_LABEL).map(([group, label]) => ({ value: 'group:' + group, label })),
        ...categories.map((category) => ({ value: 'category:' + category.id, label: category.label })),
    ];

    return 'categories' in scope && scope.categories.length > 1 ? [{ value: 'several', label: scope.categories.length + ' categories' }, ...options] : options;
}

/** The row count, a step at a time. */
function RowStepper({ value, onChange }: { value: number; onChange: (value: number) => void }) {
    return (
        <span className="border-input flex items-center rounded-lg border">
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="Fewer rows"
                disabled={value <= 1}
                onClick={() => onChange(value - 1)}
            >
                <Minus aria-hidden="true" />
            </Button>
            <span className="w-7 text-center text-sm font-semibold tabular-nums">{value}</span>
            <Button
                type="button"
                variant="ghost"
                size="icon"
                className="size-7"
                aria-label="More rows"
                disabled={value >= MAX_LIST_ROWS}
                onClick={() => onChange(value + 1)}
            >
                <Plus aria-hidden="true" />
            </Button>
        </span>
    );
}

/** A List block's settings: where it looks, how it ranks, the floors an item must clear, how many rows, and a label. */
export function ListSettings({ block, panel, patch }: SettingsProps<ListBlock>) {
    const { headerUnit } = useEditor();
    const categories = useCategories();
    const panelUnit = toFixedUnit(GAME, toPanelUnit(panel, headerUnit));
    const ranksChange = block.rank !== 'price';

    return (
        <>
            <Field label="Category">
                <ChoiceMenu
                    label="Category"
                    value={toScopeChoice(block.scope)}
                    options={scopeOptions(categories, block.scope)}
                    onChange={(choice) => patch({ scope: fromScopeChoice(choice, block.scope) })}
                />
            </Field>
            <Field label="Rank by">
                <Segmented
                    label="Rank by"
                    value={block.rank}
                    options={LIST_RANKS.map((value) => ({ value, label: RANK_LABEL[value] }))}
                    onChange={(rank) => patch({ rank })}
                    className="[&_button]:px-1.5 [&_button]:text-xs"
                />
                {ranksChange && (
                    <Segmented
                        label="Over"
                        value={block.window}
                        options={MOVER_WINDOWS.map((value) => ({ value, label: MOVER_WINDOW_LABEL[value] }))}
                        onChange={(window) => patch({ window })}
                        className="[&_button]:text-xs"
                    />
                )}
            </Field>
            <Field label="Only items with">
                <div className="grid grid-cols-[1fr_auto] items-center gap-x-2 gap-y-1.5 text-xs">
                    <NumberField
                        id={'listings-' + block.id}
                        value={block.minListings}
                        min={0}
                        max={MAX_MIN_LIQUIDITY}
                        step={10}
                        onChange={(value) => patch({ minListings: value ?? 0 })}
                    />
                    <span className="text-muted-foreground">+ listings</span>
                    <NumberField
                        id={'value-' + block.id}
                        value={block.minValue}
                        min={0}
                        max={MAX_MIN_VALUE}
                        onChange={(value) => patch({ minValue: value ?? 0, minValueUnit: block.minValue === 0 ? panelUnit : block.minValueUnit })}
                    />
                    <span className="text-muted-foreground flex items-center gap-1">
                        + <UnitMark unit={block.minValue === 0 ? panelUnit : block.minValueUnit} /> worth
                    </span>
                    {ranksChange && (
                        <>
                            <NumberField
                                id={'change-' + block.id}
                                value={block.minChangePct}
                                min={0}
                                max={100_000}
                                onChange={(value) => patch({ minChangePct: value ?? 0 })}
                            />
                            <span className="text-muted-foreground">% change or more</span>
                        </>
                    )}
                </div>
            </Field>
            <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold">Rows</span>
                <RowStepper value={block.limit} onChange={(limit) => patch({ limit })} />
            </div>
            <Field label="Label (optional)" htmlFor={'name-' + block.id}>
                <Input
                    id={'name-' + block.id}
                    value={block.name ?? ''}
                    maxLength={MAX_BLOCK_NAME}
                    placeholder={toListTitle(categories, { ...block, name: undefined })}
                    onChange={(event) => patch({ name: event.target.value || undefined })}
                />
            </Field>
        </>
    );
}
