import { useMemo, type RefObject } from 'react';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { findBlock } from '@/lib/dashboard/editor';
import { BlockMenu } from './BlockMenu';
import { BlockPicker } from './BlockPicker';
import { ANCHOR_ATTRIBUTE, useEditor, type EditorPopover } from './editor-context';
import { BlockSettings } from './BlockSettings';
import { PriceSearch } from './PriceSearch';
import { usePopoverClose } from './use-popover-close';

function toAnchorId(popover: EditorPopover): string {
    return popover.kind === 'picker' || popover.kind === 'search' ? popover.anchorId : popover.blockId;
}

/** Where a popover sits: the picker and item search under their line, a block's settings beside it. */
function toPlacement(popover: EditorPopover): { side: 'bottom' | 'right'; className: string } {
    if (popover.kind === 'picker') return { side: 'bottom', className: 'w-[344px] p-0' };

    if (popover.kind === 'search') return { side: 'bottom', className: 'w-[340px]' };

    if (popover.kind === 'menu') return { side: 'right', className: 'w-56 p-1.5' };

    return { side: 'right', className: 'w-[300px] p-0' };
}

function PopoverBody({ popover }: { popover: EditorPopover }) {
    switch (popover.kind) {
        case 'picker':
            return <BlockPicker picker={popover} />;
        case 'search':
            return <PriceSearch search={popover} />;
        case 'settings':
            return <BlockSettings blockId={popover.blockId} />;
        case 'menu':
            return <BlockMenu blockId={popover.blockId} />;
    }
}

/**
 * The editor's one popover, beside the element it belongs to. The anchor is looked up each time Radix asks for it, so a
 * block that re-renders, or a "/" line that turns into a block, still anchors it.
 */
function OpenPopover({ popover }: { popover: EditorPopover }) {
    const anchorId = toAnchorId(popover);
    const anchor = useMemo(
        () => ({
            get current() {
                return document.querySelector(`[${ANCHOR_ATTRIBUTE}="${CSS.escape(anchorId)}"]`);
            },
        }),
        [anchorId],
    );
    const { close, dismiss } = usePopoverClose(popover);
    const { side, className } = toPlacement(popover);

    return (
        <Popover open onOpenChange={(open) => !open && close()}>
            <PopoverAnchor virtualRef={anchor as RefObject<Element>} />
            <PopoverContent
                side={side}
                align="start"
                sideOffset={side === 'right' ? 12 : 6}
                collisionPadding={12}
                className={className}
                // The picker is driven from the line being typed in: it must not take the caret.
                onOpenAutoFocus={(event) => popover.kind === 'picker' && event.preventDefault()}
                onCloseAutoFocus={(event) => event.preventDefault()}
                // Escape is marked handled, so the line under a picker keeps its caret instead of taking the key as "leave".
                onEscapeKeyDown={(event) => {
                    event.preventDefault();
                    dismiss();
                }}
                onInteractOutside={(event) => {
                    // Typing on into the "/" line is not a click away from the picker.
                    if (
                        popover.kind === 'picker' &&
                        event.target instanceof Element &&
                        event.target.closest(`[${ANCHOR_ATTRIBUTE}="${CSS.escape(popover.anchorId)}"]`)
                    )
                        event.preventDefault();
                }}
            >
                <PopoverBody popover={popover} />
            </PopoverContent>
        </Popover>
    );
}

export function EditorLayer() {
    const { panels, popover } = useEditor();

    if (!popover) return null;

    // A block deleted under its open settings takes them with it.
    if ((popover.kind === 'settings' || popover.kind === 'menu') && !findBlock(panels, popover.blockId)) return null;

    return <OpenPopover popover={popover} />;
}
