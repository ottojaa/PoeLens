import type { BlockData, Panel, UnitChoice } from '@poelens/shared';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import type { DraftAction } from '@/lib/dashboard/editor';

/** Where a new block goes: before `index` of a panel, or in place of the "/" line `replaceId`. */
export interface InsertTarget {
    panelId: string;
    index: number;
    replaceId?: string;
}

/**
 * What the item search is for: the items of a new Price block, more items for one, or the item one is priced in. A new
 * block's `transient` says its "/" line came from a block's "+" button, and goes again if nothing is added.
 */
export type SearchPurpose =
    | { type: 'new'; target: InsertTarget; transient?: boolean }
    | { type: 'extend'; blockId: string }
    | { type: 'quote'; blockId: string };

/** The one popover the editor has open, anchored to a block (or to a panel's last line, `end:<panel id>`). */
export type EditorPopover =
    /** `transient`: the "/" line was put there by a block's "+" button, and goes again if nothing is picked. */
    | { kind: 'picker'; anchorId: string; target: InsertTarget; filter: string; selected: number; transient?: boolean }
    | { kind: 'search'; anchorId: string; purpose: SearchPurpose }
    | { kind: 'settings'; blockId: string }
    | { kind: 'menu'; blockId: string };

/** Where the caret goes in a line that is asked to take focus. */
export type Caret = number | 'start' | 'end';

export interface FocusRequest {
    /** A block id, `end:<panel id>` for a panel's last line, or `title:<panel id>` for its title. */
    id: string;
    caret: Caret;
}

export interface DropTarget {
    panelId: string;
    /** The dragged block lands before this index. */
    index: number;
}

export interface EditorValue {
    panels: readonly Panel[];
    data: Record<string, BlockData | null> | undefined;
    /** The page's unit, which a panel without its own follows. */
    headerUnit: UnitChoice;
    dispatch: (action: DraftAction) => void;
    popover: EditorPopover | null;
    setPopover: (popover: EditorPopover | null) => void;
    focusRequest: FocusRequest | null;
    requestFocus: (id: string, caret?: Caret) => void;
    clearFocus: () => void;
    dragging: string | null;
    setDragging: (blockId: string | null) => void;
    dropTarget: DropTarget | null;
    setDropTarget: (target: DropTarget | null) => void;
}

const EditorContext = createContext<EditorValue | null>(null);

/** The attribute every element a popover can open beside carries (a block's row, a panel's last line), set to its id. */
export const ANCHOR_ATTRIBUTE = 'data-edit-anchor';

/** The id the last, not yet written, line of a panel goes by. */
export const toEndId = (panelId: string): string => 'end:' + panelId;

/** The id a panel's title input goes by, for focus requests. */
export const toTitleId = (panelId: string): string => 'title:' + panelId;

/**
 * The ids the controls around a block answer to as focus targets, so closing a popover with Escape puts the caret back
 * where it was opened from: the block's "+" and drag handle, a Price or List block itself, and the two buttons of a Price
 * block's settings that open the item search.
 */
export const toPlusId = (blockId: string): string => 'plus:' + blockId;
export const toGripId = (blockId: string): string => 'grip:' + blockId;
export const toDataBlockId = (blockId: string): string => 'block:' + blockId;
export const toSearchOpenerId = (purpose: 'extend' | 'quote', blockId: string): string => purpose + ':' + blockId;

/** The in-place editor's shared state: the draft's panels and their data, the open popover, focus requests and a drag in progress. */
export function EditorProvider({
    panels,
    data,
    headerUnit,
    dispatch,
    children,
}: Pick<EditorValue, 'panels' | 'data' | 'headerUnit' | 'dispatch'> & { children: ReactNode }) {
    const [popover, setPopover] = useState<EditorPopover | null>(null);
    const [focusRequest, setFocusRequest] = useState<FocusRequest | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    const [dropTarget, setDropTarget] = useState<DropTarget | null>(null);

    const value = useMemo<EditorValue>(
        () => ({
            panels,
            data,
            headerUnit,
            dispatch,
            popover,
            setPopover,
            focusRequest,
            requestFocus: (id, caret = 'end') => setFocusRequest({ id, caret }),
            clearFocus: () => setFocusRequest(null),
            dragging,
            setDragging,
            dropTarget,
            setDropTarget,
        }),
        [panels, data, headerUnit, dispatch, popover, focusRequest, dragging, dropTarget],
    );

    return <EditorContext.Provider value={value}>{children}</EditorContext.Provider>;
}

export function useEditor(): EditorValue {
    const editor = useContext(EditorContext);

    if (!editor) throw new Error('useEditor needs an EditorProvider above it');

    return editor;
}
