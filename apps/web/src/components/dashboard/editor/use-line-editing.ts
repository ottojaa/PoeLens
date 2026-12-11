import type { Panel } from '@poelens/shared';
import type { KeyboardEvent } from 'react';
import { newHeadingBlock, newTextBlock } from '@/lib/dashboard/new-blocks';
import { filterPicker, toLineShortcut, toPickerFilter, toPickerSelection } from '@/lib/dashboard/text-lines';
import { useEditor } from './editor-context';
import { findNeighbourLine, useBlockActions } from './use-block-actions';

/** A line of text being edited: a block of the panel, or (with `blockId` null) the panel's blank last line. */
export interface LineRef {
    panel: Panel;
    /** The line's place in the panel; the panel's length for its last line. */
    index: number;
    blockId: string | null;
    /** What `blockId` answers to as a focus target and a popover anchor. */
    focusId: string;
}

/** The typing and keys of a line of text: markdown shortcuts, the "/" picker, Enter, Backspace and the arrows. */
export function useLineEditing(line: LineRef) {
    const { dispatch, popover, setPopover, requestFocus } = useEditor();
    const { place, pick } = useBlockActions();
    const { panel, index, blockId } = line;
    const picker = popover?.kind === 'picker' && popover.anchorId === line.focusId ? popover : null;
    const end = { panelId: panel.id, index: panel.blocks.length };

    /** The panel's last line becomes a real block on its first keystroke; the caret follows it. */
    const write = (value: string): string | undefined => {
        if (blockId) {
            dispatch({ type: 'patchBlock', blockId, patch: { markdown: value } });

            return blockId;
        }

        const block = newTextBlock(value);

        if (!place(end, [block])) return undefined;

        requestFocus(block.id, value.length);

        return block.id;
    };

    /** "# " turns the line into a heading; "---" into a divider with a fresh line under it (the panel's last line already is one). */
    const applyShortcut = (shortcut: 'heading' | 'divider'): void => {
        const heading = newHeadingBlock();
        const below = newTextBlock();
        const target = blockId ? { ...end, replaceId: blockId } : end;
        const blocks = shortcut === 'divider' && blockId ? [heading, below] : [heading];

        if (!place(target, blocks)) return;

        setPopover(null);

        if (shortcut === 'heading') return requestFocus(heading.id, 0);

        requestFocus(blockId ? below.id : line.focusId, 0);
    };

    const onChange = (value: string) => {
        const shortcut = toLineShortcut(value);

        if (shortcut) return applyShortcut(shortcut);

        const id = write(value);
        const filter = toPickerFilter(value);

        if (id && filter !== null) {
            const kept = picker && picker.filter === filter ? picker.selected : 0;

            return setPopover({
                kind: 'picker',
                anchorId: id,
                target: { panelId: panel.id, index, replaceId: id },
                filter,
                selected: kept,
                transient: picker?.transient,
            });
        }

        if (picker) setPopover(null);
    };

    /** Keys while the picker is open: arrows move through its tiles, Enter picks one. Answers whether it took the key. */
    const onPickerKey = (event: KeyboardEvent<HTMLTextAreaElement>): boolean => {
        if (!picker) return false;

        const entries = filterPicker(picker.filter);
        const selected = toPickerSelection(event.key, picker.selected, entries.length);

        if (selected !== undefined) {
            event.preventDefault();
            setPopover({ ...picker, selected });

            return true;
        }

        if (event.key !== 'Enter') return false;

        event.preventDefault();

        const entry = entries[picker.selected];

        if (entry) pick(entry.type, picker);

        return true;
    };

    const splitLine = (value: string, caret: number) => {
        const below = newTextBlock(value.slice(caret));

        if (!blockId) {
            if (place(end, [newTextBlock()])) requestFocus(line.focusId, 0);

            return;
        }

        if (!place({ panelId: panel.id, index: index + 1 }, [below])) return;

        dispatch({ type: 'patchBlock', blockId, patch: { markdown: value.slice(0, caret) } });
        requestFocus(below.id, 0);
    };

    /** Backspace at the start of a line: joins it onto a line of text above, or drops it when it is empty under anything else. */
    const joinUp = (value: string): boolean => {
        const above = panel.blocks[index - 1];

        if (!above) return false;

        if (above.type === 'text') {
            if (blockId) dispatch({ type: 'mergeUp', blockId });

            requestFocus(above.id, above.markdown.length);

            return true;
        }

        if (value !== '') return false;

        if (blockId) dispatch({ type: 'removeBlock', blockId });

        if (above.type === 'heading') requestFocus(above.id);

        return blockId !== null || above.type === 'heading';
    };

    const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
        if (onPickerKey(event)) return;

        const { value, selectionStart, selectionEnd } = event.currentTarget;
        const atStart = selectionStart === 0 && selectionEnd === 0;

        if (event.key === 'Enter' && !event.shiftKey) {
            event.preventDefault();

            return splitLine(value, selectionStart);
        }

        if (event.key === 'Backspace' && atStart && joinUp(value)) return event.preventDefault();

        // Escape that closed a popover (which handles it before the line does) leaves the caret where it is.
        if (event.key === 'Escape' && !picker && !event.defaultPrevented) return event.currentTarget.blur();

        if ((event.key === 'ArrowUp' || event.key === 'ArrowDown') && !value.includes('\n')) {
            const step = event.key === 'ArrowUp' ? -1 : 1;
            const target = findNeighbourLine(panel, index, step);

            if (!target) return;

            event.preventDefault();
            requestFocus(target, step === 1 ? 'start' : 'end');
        }
    };

    return { onChange, onKeyDown, pickerOpen: picker !== null };
}
