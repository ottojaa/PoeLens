import { findBlock } from '@/lib/dashboard/editor';
import { toDataBlockId, toEndId, toGripId, toPlusId, toSearchOpenerId, useEditor, type EditorPopover } from './editor-context';

/**
 * Closing the editor's popover. A click elsewhere only closes it (`close`); Escape (`dismiss`) also puts focus back where
 * the popover was opened from: the "/" line, a block's "+", the block itself, its handle, or the settings button that
 * opened the item search.
 */
export function usePopoverClose(popover: EditorPopover) {
    const { panels, dispatch, setPopover, requestFocus } = useEditor();

    /** Takes away a "/" line a block's "+" made, and answers the focus id of that "+". */
    const dropLine = (lineId: string): string | undefined => {
        const found = findBlock(panels, lineId);
        const above = found?.panel.blocks[found.index - 1];

        dispatch({ type: 'removeBlock', blockId: lineId });

        return above && toPlusId(above.id);
    };

    /** Closes the popover (an item search for a block goes back to its settings) and answers where focus belongs now. */
    const closeAndFindFocus = (): string | undefined => {
        if (popover.kind === 'settings' || popover.kind === 'menu') {
            setPopover(null);

            return popover.kind === 'settings' ? toDataBlockId(popover.blockId) : toGripId(popover.blockId);
        }

        if (popover.kind === 'search' && popover.purpose.type !== 'new') {
            const { type, blockId } = popover.purpose;

            setPopover({ kind: 'settings', blockId });

            return toSearchOpenerId(type, blockId);
        }

        setPopover(null);

        const target = popover.kind === 'picker' ? popover.target : popover.purpose.type === 'new' ? popover.purpose.target : undefined;
        const transient = popover.kind === 'picker' ? popover.transient : popover.purpose.type === 'new' && popover.purpose.transient;

        if (!target) return undefined;

        if (target.replaceId && transient) return dropLine(target.replaceId);

        // The picker never takes the caret from its line, so only the item search hands it back.
        if (popover.kind === 'picker') return undefined;

        return target.replaceId ?? toEndId(target.panelId);
    };

    return {
        close: () => void closeAndFindFocus(),
        dismiss: () => {
            const focus = closeAndFindFocus();

            if (focus) requestFocus(focus);
        },
    };
}
