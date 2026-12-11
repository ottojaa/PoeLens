import type { Block, BlockType, Panel } from '@poelens/shared';
import { useLayoutEffect, useRef } from 'react';
import { toast } from 'sonner';
import { hasRoomForBlock } from '@/lib/dashboard/editor';
import { newHeadingBlock, newListBlock, newPriceBlock, newTextBlock } from '@/lib/dashboard/new-blocks';
import { toEndId, useEditor, type Caret, type EditorPopover, type InsertTarget } from './editor-context';

/**
 * Runs `focus` when the editor asks the element `id` to take focus, then marks the request done. A layout effect, so
 * the caret moves in the same commit as the keystroke that asked for it, before the next key is handled.
 */
export function useFocusRequest(id: string, focus: (caret: Caret) => void): void {
    const { focusRequest, clearFocus } = useEditor();
    // `focus` is a fresh closure each render; the request is what this reacts to.
    const latest = useRef(focus);

    latest.current = focus;

    useLayoutEffect(() => {
        if (focusRequest?.id !== id) return;

        latest.current(focusRequest.caret);
        clearFocus();
    }, [focusRequest, id, clearFocus]);
}

/** Where a caret request lands in text of a given length. */
export function toCaretOffset(caret: Caret, length: number): number {
    if (caret === 'start') return 0;

    return caret === 'end' ? length : Math.min(caret, length);
}

/** The line of text or heading above (`step` -1) or below (+1) a block, or the panel's last line below the last block. */
export function findNeighbourLine(panel: Panel, index: number, step: 1 | -1): string | undefined {
    for (let at = index + step; at >= 0 && at < panel.blocks.length; at += step) {
        const block = panel.blocks[at];

        if (block?.type === 'text' || block?.type === 'heading') return block.id;
    }

    return step === 1 && index < panel.blocks.length ? toEndId(panel.id) : undefined;
}

/** Putting new blocks on a panel: from the block picker, from the item search, and as new lines. */
export function useBlockActions() {
    const { panels, dispatch, setPopover, requestFocus } = useEditor();

    /** Places blocks at the target, unless the panel is full. Answers whether it did. */
    const place = (target: InsertTarget, blocks: Block[]): boolean => {
        const panel = panels.find((candidate) => candidate.id === target.panelId);

        if (!panel || !hasRoomForBlock(panel, blocks.length - (target.replaceId ? 1 : 0))) {
            toast.error('This panel is full. Remove a block first.');

            return false;
        }

        dispatch(
            target.replaceId
                ? { type: 'replaceBlock', blockId: target.replaceId, blocks }
                : { type: 'insertBlocks', panelId: target.panelId, index: target.index, blocks },
        );

        return true;
    };

    /** What picking a type in the block picker does: text and headings take the caret, a List opens its settings, Price its item search. */
    const pick = (type: BlockType, picker: Extract<EditorPopover, { kind: 'picker' }>) => {
        const { anchorId, target, transient } = picker;

        // The "/…" a line was filtering the picker with is not part of what it becomes.
        if (target.replaceId) dispatch({ type: 'patchBlock', blockId: target.replaceId, patch: { markdown: '' } });

        if (type === 'price') return setPopover({ kind: 'search', anchorId, purpose: { type: 'new', target, transient } });

        setPopover(null);

        if (type === 'text') {
            if (target.replaceId) return requestFocus(target.replaceId, 0);

            const line = newTextBlock();

            return place(target, [line]) && requestFocus(line.id, 0);
        }

        const block = type === 'heading' ? newHeadingBlock() : newListBlock();

        if (!place(target, [block])) return;

        if (block.type === 'heading') return requestFocus(block.id);

        setPopover({ kind: 'settings', blockId: block.id });
    };

    /** One Price block holding every item picked in the search. */
    const addPrice = (target: InsertTarget, items: readonly number[]) => {
        if (items.length > 0) place(target, [newPriceBlock(items)]);

        setPopover(null);
    };

    return { place, pick, addPrice };
}
