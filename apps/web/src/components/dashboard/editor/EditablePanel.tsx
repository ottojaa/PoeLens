import type { Panel } from '@poelens/shared';
import type { DragEvent, ReactNode } from 'react';
import { findBlock, hasRoomForBlock } from '@/lib/dashboard/editor';
import { cn } from '@/lib/utils';
import { ANCHOR_ATTRIBUTE, toEndId, useEditor, type DropTarget } from './editor-context';
import { BLOCK_DRAG_TYPE, EditableBlock } from './EditableBlock';
import { PanelHeader } from './PanelHeader';
import { TextLine } from './TextLine';

/** Where a block dragged over the panel would land: before the row under the pointer, or after it past the row's middle. */
function toDropIndex(panel: Panel, event: DragEvent<HTMLElement>): number {
    const row = event.target instanceof Element ? event.target.closest('[data-block-row]') : null;

    if (!row) return panel.blocks.length;

    const index = Number(row.getAttribute('data-block-row'));
    const rect = row.getBoundingClientRect();

    return event.clientY < rect.top + rect.height / 2 ? index : index + 1;
}

/** Which edge of block `index` shows the drop line, if the drop lands next to it. */
function toDropEdge(panel: Panel, index: number, target: DropTarget | null): 'top' | 'bottom' | null {
    if (target?.panelId !== panel.id) return null;

    if (target.index === index) return 'top';

    return index === panel.blocks.length - 1 && target.index === panel.blocks.length ? 'bottom' : null;
}

/** Drag and drop of blocks onto this panel, from it or from another one with room. */
function useBlockDrop(panel: Panel) {
    const { panels, dispatch, dragging, dropTarget, setDragging, setDropTarget } = useEditor();
    const source = dragging ? findBlock(panels, dragging) : undefined;
    const accepts = source !== undefined && (source.panel.id === panel.id || hasRoomForBlock(panel));

    const onDragOver = (event: DragEvent<HTMLElement>) => {
        if (!dragging || !event.dataTransfer.types.includes(BLOCK_DRAG_TYPE)) return;

        if (!accepts) {
            event.dataTransfer.dropEffect = 'none';

            return;
        }

        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';

        const index = toDropIndex(panel, event);

        if (dropTarget?.panelId !== panel.id || dropTarget.index !== index) setDropTarget({ panelId: panel.id, index });
    };

    const onDrop = (event: DragEvent<HTMLElement>) => {
        if (!dragging || !accepts) return;

        event.preventDefault();
        dispatch({ type: 'moveBlock', blockId: dragging, panelId: panel.id, index: dropTarget?.panelId === panel.id ? dropTarget.index : panel.blocks.length });
        setDragging(null);
        setDropTarget(null);
    };

    return { onDragOver, onDrop, full: dragging !== null && !accepts };
}

interface EditablePanelProps {
    panel: Panel;
    fitContent: boolean;
    /** Sits at the top of the panel's body, above its blocks. */
    slot?: ReactNode;
    /** One more button in the header, beside the unit. */
    headerAction?: ReactNode;
    /** More items at the top of the panel's menu. */
    menuItems?: ReactNode;
}

/**
 * A panel being edited in place: its title, its blocks with their gutters, and a blank last line to type into. `slot`,
 * `headerAction` and `menuItems` are the places for panel-wide commands ("Describe a panel" uses all three).
 */
export function EditablePanel({ panel, fitContent, slot, headerAction, menuItems }: EditablePanelProps) {
    const { dropTarget } = useEditor();
    const { onDragOver, onDrop, full } = useBlockDrop(panel);
    const endId = toEndId(panel.id);

    return (
        <div className={cn('bg-card relative flex min-h-0 flex-col overflow-hidden rounded-xl border', !fitContent && 'h-full', full && 'opacity-60')}>
            <PanelHeader panel={panel} action={headerAction} menuItems={menuItems} />
            <div onDragOver={onDragOver} onDrop={onDrop} className={cn('@container pr-1 pb-1.5 pl-9', !fitContent && 'min-h-0 flex-1 overflow-y-auto')}>
                {slot}
                {panel.blocks.map((block, index) => (
                    <EditableBlock key={block.id} panel={panel} index={index} dropEdge={toDropEdge(panel, index, dropTarget)} />
                ))}
                <div {...{ [ANCHOR_ATTRIBUTE]: endId }} className="relative px-3 py-1">
                    {panel.blocks.length === 0 && dropTarget?.panelId === panel.id && (
                        <span aria-hidden="true" className="bg-primary absolute inset-x-2 top-0 h-0.5 rounded-full" />
                    )}
                    <TextLine line={{ panel, index: panel.blocks.length, blockId: null, focusId: endId }} markdown="" last />
                </div>
            </div>
        </div>
    );
}
