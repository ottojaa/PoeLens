import type { Block, Panel } from '@poelens/shared';
import { GripVertical, Plus } from 'lucide-react';
import { useRef, type DragEvent, type KeyboardEvent } from 'react';
import { newTextBlock } from '@/lib/dashboard/new-blocks';
import { isRuled } from '@/lib/dashboard/text-lines';
import { cn } from '@/lib/utils';
import { BlockFrame } from '../blocks/BlockFrame';
import { BlockBody } from '../blocks/BlockView';
import { ANCHOR_ATTRIBUTE, toDataBlockId, toGripId, toPlusId, useEditor } from './editor-context';
import { HeadingLine, TextLine } from './TextLine';
import { useBlockActions, useFocusRequest } from './use-block-actions';

/** The data type a dragged block carries, so a drop of anything else (a file, a link) is ignored. */
export const BLOCK_DRAG_TYPE = 'application/x-poelens-block';

/** The "+" and the drag handle to the left of a block, shown while the pointer is over it or a control in it has focus. */
function Gutter({ panel, index, block, open }: { panel: Panel; index: number; block: Block; open: boolean }) {
    const { setPopover, requestFocus, dispatch, setDragging, setDropTarget } = useEditor();
    const { place } = useBlockActions();
    const plus = useRef<HTMLButtonElement>(null);
    const grip = useRef<HTMLButtonElement>(null);
    const isLine = block.type === 'text' || block.type === 'heading';

    useFocusRequest(toPlusId(block.id), () => plus.current?.focus());
    useFocusRequest(toGripId(block.id), () => grip.current?.focus());

    /** "+" puts a "/" line under the block with the picker open on it; picking nothing takes the line away again. */
    const addBelow = () => {
        const line = newTextBlock('/');

        if (!place({ panelId: panel.id, index: index + 1 }, [line])) return;

        setPopover({
            kind: 'picker',
            anchorId: line.id,
            target: { panelId: panel.id, index: index + 1, replaceId: line.id },
            filter: '',
            selected: 0,
            transient: true,
        });
        requestFocus(line.id, 'end');
    };

    const openOptions = () => setPopover(open ? null : { kind: isLine ? 'menu' : 'settings', blockId: block.id });

    /** Alt with an arrow moves the block up or down its panel; the handle keeps focus. */
    const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
        if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;

        event.preventDefault();

        const to = event.key === 'ArrowUp' ? index - 1 : index + 2;

        if (to < 0 || to > panel.blocks.length) return;

        dispatch({ type: 'moveBlock', blockId: block.id, panelId: panel.id, index: to });
        requestFocus(toGripId(block.id));
    };

    const onDragStart = (event: DragEvent<HTMLButtonElement>) => {
        const row = event.currentTarget.closest('[data-block-row]');

        event.dataTransfer.setData(BLOCK_DRAG_TYPE, block.id);
        event.dataTransfer.effectAllowed = 'move';

        if (row) event.dataTransfer.setDragImage(row, 24, 16);

        setPopover(null);
        setDragging(block.id);
    };

    return (
        <div
            className={cn(
                'absolute top-1 -left-8 flex items-center opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100',
                open && 'opacity-100',
            )}
        >
            <button
                ref={plus}
                type="button"
                aria-label="Add a block below"
                title="Add a block below"
                onClick={addBelow}
                className="text-muted-foreground hover:text-foreground hover:bg-accent grid size-[18px] place-items-center rounded"
            >
                <Plus aria-hidden="true" className="size-3.5" />
            </button>
            <button
                ref={grip}
                type="button"
                draggable
                aria-label={isLine ? 'Move, turn into or delete this line' : 'Move or set up this block'}
                aria-description="Alt and arrow keys move it up or down."
                aria-expanded={open}
                title="Drag to move · click for options"
                onClick={openOptions}
                onKeyDown={onKeyDown}
                onDragStart={onDragStart}
                onDragEnd={() => {
                    setDragging(null);
                    setDropTarget(null);
                }}
                className="text-muted-foreground hover:text-foreground hover:bg-accent grid size-[18px] cursor-grab place-items-center rounded active:cursor-grabbing"
            >
                <GripVertical aria-hidden="true" className="size-3.5" />
            </button>
        </div>
    );
}

/** A Price or List block as it reads, which opens its settings when clicked. Its rows are not links while editing. */
function DataBlock({ block, open }: { block: Block; open: boolean }) {
    const { data, setPopover } = useEditor();
    const self = useRef<HTMLDivElement>(null);
    const openSettings = () => setPopover(open ? null : { kind: 'settings', blockId: block.id });

    useFocusRequest(toDataBlockId(block.id), () => self.current?.focus());

    return (
        <div
            ref={self}
            role="button"
            tabIndex={0}
            aria-label={'Set up this ' + block.type + ' block'}
            aria-expanded={open}
            onClick={openSettings}
            onKeyDown={(event) => {
                if (event.key !== 'Enter' && event.key !== ' ') return;

                event.preventDefault();
                openSettings();
            }}
            className="focus-visible:ring-ring/50 cursor-pointer rounded-md outline-none focus-visible:ring-[3px]"
        >
            <div inert className="pointer-events-none">
                <BlockBody block={block} data={data?.[block.id]} editing />
            </div>
        </div>
    );
}

/** One block of a panel being edited: typed into in place, or set up from a popover, with a gutter to add and move. */
export function EditableBlock({ panel, index, dropEdge }: { panel: Panel; index: number; dropEdge: 'top' | 'bottom' | null }) {
    const { popover, dragging } = useEditor();
    const block = panel.blocks[index];

    if (!block) return null;

    const open = (popover?.kind === 'settings' || popover?.kind === 'menu') && popover.blockId === block.id;

    return (
        <div
            data-block-row={index}
            {...{ [ANCHOR_ATTRIBUTE]: block.id }}
            className={cn(
                'group/row relative rounded-lg',
                open && 'bg-accent/60',
                dragging === block.id && 'opacity-40',
                block.type !== 'text' && block.type !== 'heading' && 'hover:bg-accent/40',
            )}
        >
            <Gutter panel={panel} index={index} block={block} open={open} />
            {dropEdge && (
                <span
                    aria-hidden="true"
                    className={cn('bg-primary absolute inset-x-2 z-10 h-0.5 rounded-full', dropEdge === 'top' ? '-top-px' : '-bottom-px')}
                />
            )}
            <BlockFrame type={block.type} ruled={isRuled(panel.blocks[index - 1], block)}>
                {block.type === 'text' && <TextLine line={{ panel, index, blockId: block.id, focusId: block.id }} markdown={block.markdown} last={false} />}
                {block.type === 'heading' && <HeadingLine panel={panel} index={index} block={block} />}
                {(block.type === 'price' || block.type === 'list') && <DataBlock block={block} open={open} />}
            </BlockFrame>
        </div>
    );
}
