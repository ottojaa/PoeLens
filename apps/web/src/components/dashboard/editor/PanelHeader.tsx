import { MAX_PANEL_TITLE, UnitChoiceSchema, UNITS, type Panel, type UnitChoice } from '@poelens/shared';
import { ChevronDown, MoreHorizontal, Smartphone, Trash2 } from 'lucide-react';
import { useRef, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import {
    DropdownMenu,
    DropdownMenuCheckboxItem,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { UNIT_ITEM_NAME, toPanelUnit } from '@/lib/dashboard/panel-unit';
import { UnitMark } from '../blocks/UnitMark';
import { toEndId, toTitleId, useEditor } from './editor-context';
import { useFocusRequest } from './use-block-actions';

/** The panel's own unit, or the page's (`page`) when it has none. */
type UnitPick = UnitChoice | 'page';

/** What the prices of a panel are in: the page's unit, Auto, or one of the three. */
function UnitMenu({ panel }: { panel: Panel }) {
    const { headerUnit, dispatch } = useEditor();
    const unit = toPanelUnit(panel, headerUnit);

    const pick = (value: string) => {
        const parsed = UnitChoiceSchema.safeParse(value);

        dispatch({ type: 'patchPanel', id: panel.id, patch: { unit: parsed.success ? parsed.data : null } });
    };

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                {/* In a narrow panel the pill drops its arrow and padding first, so the title keeps its room. */}
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-6 shrink-0 gap-1 rounded-full px-1.5 text-[11px] @max-[260px]/header:has-[>svg]:px-1"
                    aria-label={'Prices in this panel are in ' + unit}
                >
                    {unit === 'auto' ? <span className="px-0.5 font-semibold @max-[260px]/header:px-0">Auto</span> : <UnitMark unit={unit} />}
                    <ChevronDown aria-hidden="true" className="text-muted-foreground size-3 @max-[260px]/header:hidden" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuLabel className="text-muted-foreground text-xs">Prices in this panel are in</DropdownMenuLabel>
                <DropdownMenuRadioGroup value={panel.unit ?? 'page'} onValueChange={pick}>
                    <DropdownMenuRadioItem value={'page' satisfies UnitPick}>The page's unit</DropdownMenuRadioItem>
                    <DropdownMenuRadioItem value={'auto' satisfies UnitPick}>Auto: what suits each price</DropdownMenuRadioItem>
                    {UNITS.map((value) => (
                        <DropdownMenuRadioItem key={value} value={value} className="gap-2">
                            <UnitMark unit={value} />
                            {UNIT_ITEM_NAME[value]}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
                <DropdownMenuSeparator />
                <p className="text-muted-foreground px-2 py-1.5 text-xs">A Price block can still pick its own “priced in” item.</p>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function PanelMenu({ panel, items }: { panel: Panel; items?: ReactNode }) {
    const { dispatch } = useEditor();
    const label = panel.title || 'this panel';

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground size-7 shrink-0 @max-[260px]/header:size-6"
                    aria-label={'More for ' + label}
                >
                    <MoreHorizontal aria-hidden="true" />
                </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                // An item that put the caret into a field ("Describe a change…") keeps it there, rather than the menu
                // handing the focus back to its button once it has closed.
                onCloseAutoFocus={(event) => document.activeElement instanceof HTMLTextAreaElement && event.preventDefault()}
            >
                {items}
                <DropdownMenuCheckboxItem
                    checked={panel.hideOnPhone}
                    onCheckedChange={(hideOnPhone) => dispatch({ type: 'patchPanel', id: panel.id, patch: { hideOnPhone } })}
                >
                    <Smartphone aria-hidden="true" />
                    Hide on phone
                </DropdownMenuCheckboxItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onSelect={() => dispatch({ type: 'removePanel', id: panel.id })}>
                    <Trash2 aria-hidden="true" />
                    Delete panel
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/**
 * The top of a panel being edited: its title, typed in place, its unit and its menu. `action` is one more button beside
 * the unit and `menuItems` go first in the menu, for panel-wide commands.
 */
export function PanelHeader({ panel, action, menuItems }: { panel: Panel; action?: ReactNode; menuItems?: ReactNode }) {
    const { dispatch, requestFocus } = useEditor();
    const input = useRef<HTMLInputElement>(null);

    useFocusRequest(toTitleId(panel.id), () => input.current?.focus());

    return (
        // A container, so a narrow panel drops the "Hidden on phone" pill and slims its buttons before its title loses its room.
        <div className="@container/header shrink-0">
            <div className="flex min-h-[30px] items-center gap-2 pt-2.5 pr-2 pb-1 pl-4 @max-[260px]/header:gap-1 @max-[260px]/header:pr-1.5 @max-[260px]/header:pl-3">
                <input
                    ref={input}
                    value={panel.title}
                    maxLength={MAX_PANEL_TITLE}
                    spellCheck={false}
                    aria-label="Panel title"
                    placeholder="Untitled panel"
                    onChange={(event) => dispatch({ type: 'patchPanel', id: panel.id, patch: { title: event.target.value } })}
                    onKeyDown={(event) => {
                        if (event.key === 'Escape') return event.currentTarget.blur();

                        if (event.key !== 'Enter' && event.key !== 'ArrowDown') return;

                        event.preventDefault();
                        requestFocus(panel.blocks[0]?.type === 'text' || panel.blocks[0]?.type === 'heading' ? panel.blocks[0].id : toEndId(panel.id), 'start');
                    }}
                    className="placeholder:text-muted-foreground/70 m-0 min-w-10 flex-1 truncate bg-transparent p-0 text-[15px] font-semibold tracking-tight outline-none"
                />
                {panel.hideOnPhone && (
                    <span className="border-input text-muted-foreground hidden max-w-[35%] min-w-0 truncate rounded-full border px-1.5 text-[11px] font-semibold @[300px]/header:inline">
                        Hidden on phone
                    </span>
                )}
                <UnitMenu panel={panel} />
                {action}
                <PanelMenu panel={panel} items={menuItems} />
            </div>
        </div>
    );
}
