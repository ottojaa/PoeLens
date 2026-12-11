import { MAX_PRICE_ITEMS, type Panel, type PriceBlock } from '@poelens/shared';
import { findBlock } from '@/lib/dashboard/editor';
import { UNIT_ITEM_NAME, toPanelUnit, toUnitName } from '@/lib/dashboard/panel-unit';
import { useEditor, type EditorPopover } from './editor-context';
import { ItemSearch } from './ItemSearch';
import { useBlockActions } from './use-block-actions';
import { usePopoverClose } from './use-popover-close';

/** The panel a search is for, and the Price block it changes (absent for a new block). */
function useSearchTarget(purpose: Extract<EditorPopover, { kind: 'search' }>['purpose']): { panel: Panel | undefined; block: PriceBlock | undefined } {
    const { panels } = useEditor();

    if (purpose.type === 'new') return { panel: panels.find((panel) => panel.id === purpose.target.panelId), block: undefined };

    const found = findBlock(panels, purpose.blockId);
    const block = found?.panel.blocks[found.index];

    return { panel: found?.panel, block: block?.type === 'price' ? block : undefined };
}

/** The item search of a Price block: the items of a new block, more items for one, or the item one is priced in. */
export function PriceSearch({ search }: { search: Extract<EditorPopover, { kind: 'search' }> }) {
    const { headerUnit, dispatch, setPopover } = useEditor();
    const { addPrice } = useBlockActions();
    const { purpose } = search;
    const { panel, block } = useSearchTarget(purpose);
    const unit = panel ? toPanelUnit(panel, headerUnit) : headerUnit;
    const backToSettings = () => block && setPopover({ kind: 'settings', blockId: block.id });
    // The close button does what Escape does: a "/" line a "+" made goes again, and focus goes back where the search was opened.
    const { dismiss } = usePopoverClose(search);

    if (purpose.type === 'quote') {
        return (
            <ItemSearch
                title="Price in…"
                mode="single"
                exclude={block?.items ?? []}
                unit={unit}
                none={{ label: "The panel's currency", detail: unit === 'auto' ? 'Auto: the unit that suits each item' : UNIT_ITEM_NAME[unit], unit }}
                current={block?.quote ?? null}
                onPick={(quote) => {
                    if (block) dispatch({ type: 'patchBlock', blockId: block.id, patch: { quote } });

                    backToSettings();
                }}
                onClose={dismiss}
            />
        );
    }

    const room = MAX_PRICE_ITEMS - (block?.items.length ?? 0);

    return (
        <ItemSearch
            title={block ? 'Add items' : 'Price'}
            mode="multi"
            exclude={block?.items ?? []}
            unit={unit}
            limit={room}
            footnote={
                block?.quote
                    ? 'Priced in the item this block is priced in.'
                    : 'Priced in ' + toUnitName(unit) + ", the panel's currency. Change it later per block."
            }
            onAdd={(items) => {
                if (purpose.type === 'new') return addPrice(purpose.target, items);

                if (block) dispatch({ type: 'patchBlock', blockId: block.id, patch: { items: [...block.items, ...items].slice(0, MAX_PRICE_ITEMS) } });

                backToSettings();
            }}
            onClose={dismiss}
        />
    );
}
