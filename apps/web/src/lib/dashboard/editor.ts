import {
    MAX_BLOCKS,
    normalize,
    type Block,
    type Dashboard,
    type HeadingBlock,
    type ListBlock,
    type Panel,
    type PriceBlock,
    type TextBlock,
} from '@poelens/shared';
import { produce, type Draft as Mutable } from 'immer';

/** What an edit changes: the dashboard's name and its panels. The revision and position stay with the stored dashboard. */
export interface Draft {
    name: string;
    panels: Panel[];
}

export type PanelPatch = Partial<Pick<Panel, 'title' | 'unit' | 'hideOnPhone'>>;

type Settings<T> = Partial<Omit<T, 'id' | 'type' | 'v'>>;

export type BlockPatch = Settings<PriceBlock> | Settings<ListBlock> | Settings<TextBlock> | Settings<HeadingBlock>;

export type DraftAction =
    | { type: 'reset'; draft: Draft }
    | { type: 'rename'; name: string }
    /** The panels as a gesture or a keyboard step laid them out. */
    | { type: 'layout'; panels: Panel[] }
    | { type: 'addPanel'; panel: Panel }
    | { type: 'removePanel'; id: string }
    | { type: 'patchPanel'; id: string; patch: PanelPatch }
    /** Replaces a panel's title and blocks at once: what "Describe a panel" built, or what was there before it (Undo). */
    | { type: 'fillPanel'; id: string; content: Pick<Panel, 'title' | 'blocks'> }
    /** Puts blocks into a panel before `index` (its length appends). */
    | { type: 'insertBlocks'; panelId: string; index: number; blocks: Block[] }
    /** Puts blocks where one block was: a line that becomes a heading, or a "/" line that becomes the block picked. */
    | { type: 'replaceBlock'; blockId: string; blocks: Block[] }
    | { type: 'patchBlock'; blockId: string; patch: BlockPatch }
    | { type: 'removeBlock'; blockId: string }
    /** Moves a block before `index` of a panel, the same one or another. */
    | { type: 'moveBlock'; blockId: string; panelId: string; index: number }
    /** Joins a line of text onto the line above it, which must be text too. */
    | { type: 'mergeUp'; blockId: string };

export function toDraft(dashboard: Pick<Dashboard, 'name' | 'panels'>): Draft {
    return { name: dashboard.name, panels: dashboard.panels };
}

/** Whether a panel can take `count` more blocks. */
export function hasRoomForBlock(panel: Pick<Panel, 'blocks'>, count = 1): boolean {
    return panel.blocks.length + count <= MAX_BLOCKS;
}

/** Where a block is: its panel and its index there. */
export function findBlock(panels: readonly Panel[], blockId: string): { panel: Panel; index: number } | undefined {
    for (const panel of panels) {
        const index = panel.blocks.findIndex((block) => block.id === blockId);

        if (index >= 0) return { panel, index };
    }

    return undefined;
}

function locate(draft: Mutable<Draft>, blockId: string): { panel: Mutable<Panel>; index: number } | undefined {
    for (const panel of draft.panels) {
        const index = panel.blocks.findIndex((block) => block.id === blockId);

        if (index >= 0) return { panel, index };
    }

    return undefined;
}

function moveBlock(draft: Mutable<Draft>, blockId: string, panelId: string, index: number): void {
    const from = locate(draft, blockId);
    const to = draft.panels.find((panel) => panel.id === panelId);

    if (!from || !to || (from.panel !== to && !hasRoomForBlock(to))) return;

    const [moved] = from.panel.blocks.splice(from.index, 1);
    // Taking the block out shifts every later block of its own panel up by one.
    const at = from.panel === to && from.index < index ? index - 1 : index;

    if (moved) to.blocks.splice(Math.min(at, to.blocks.length), 0, moved);
}

function mergeUp(draft: Mutable<Draft>, blockId: string): void {
    const found = locate(draft, blockId);
    const above = found && found.panel.blocks[found.index - 1];
    const line = found && found.panel.blocks[found.index];

    if (!found || above?.type !== 'text' || line?.type !== 'text') return;

    above.markdown += line.markdown;
    found.panel.blocks.splice(found.index, 1);
}

/** Applies one edit to the blocks of a draft. */
function editBlocks(draft: Mutable<Draft>, action: Extract<DraftAction, { blockId: string } | { panelId: string }>): void {
    switch (action.type) {
        case 'insertBlocks': {
            const panel = draft.panels.find((candidate) => candidate.id === action.panelId);

            if (panel && hasRoomForBlock(panel, action.blocks.length)) panel.blocks.splice(action.index, 0, ...action.blocks);

            return;
        }

        case 'replaceBlock': {
            const found = locate(draft, action.blockId);

            if (found && hasRoomForBlock(found.panel, action.blocks.length - 1)) found.panel.blocks.splice(found.index, 1, ...action.blocks);

            return;
        }

        case 'patchBlock': {
            const found = locate(draft, action.blockId);

            if (found) Object.assign(found.panel.blocks[found.index]!, action.patch);

            return;
        }

        case 'removeBlock': {
            const found = locate(draft, action.blockId);

            if (found) found.panel.blocks.splice(found.index, 1);

            return;
        }

        case 'moveBlock':
            return moveBlock(draft, action.blockId, action.panelId, action.index);
        case 'mergeUp':
            return mergeUp(draft, action.blockId);
    }
}

/** Applies one edit. Immer keeps the previous draft untouched, so React sees a new object only where something changed. */
export function draftReducer(state: Draft, action: DraftAction): Draft {
    if (action.type === 'reset') return action.draft;

    return produce(state, (draft) => {
        switch (action.type) {
            case 'rename':
                draft.name = action.name;

                return;
            case 'layout':
                draft.panels = action.panels;

                return;
            case 'addPanel':
                draft.panels = normalize([...draft.panels, action.panel]);

                return;
            case 'removePanel':
                draft.panels = normalize(draft.panels.filter((panel) => panel.id !== action.id));

                return;

            case 'patchPanel': {
                const panel = draft.panels.find((candidate) => candidate.id === action.id);

                if (panel) Object.assign(panel, action.patch);

                return;
            }

            case 'fillPanel': {
                const panel = draft.panels.find((candidate) => candidate.id === action.id);

                if (panel) Object.assign(panel, { title: action.content.title, blocks: action.content.blocks });

                return;
            }

            default:
                editBlocks(draft, action);
        }
    });
}

/** The draft as it is saved: lines of text left empty are dropped, as the editor's blank last line always is. */
export function toSaved(draft: Draft): Draft {
    return {
        ...draft,
        panels: draft.panels.map((panel) => ({ ...panel, blocks: panel.blocks.filter((block) => block.type !== 'text' || block.markdown.trim() !== '') })),
    };
}

/** Whether the draft, as it would be saved, differs from the stored dashboard. */
export function isDirty(draft: Draft, stored: Pick<Dashboard, 'name' | 'panels'>): boolean {
    const saved = toSaved(draft);

    return saved.name !== stored.name || JSON.stringify(saved.panels) !== JSON.stringify(stored.panels);
}
