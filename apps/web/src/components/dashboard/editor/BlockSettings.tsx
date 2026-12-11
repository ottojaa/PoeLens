import type { Block, Panel } from '@poelens/shared';
import { Copy, Trash2, X } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { findBlock, type BlockPatch } from '@/lib/dashboard/editor';
import { toDuplicate } from '@/lib/dashboard/new-blocks';
import { useEditor } from './editor-context';
import { ListSettings } from './ListSettings';
import { PriceSettings } from './PriceSettings';
import { useBlockActions } from './use-block-actions';

/** Duplicating a block (the copy goes under it) and deleting it, from its settings or its menu. */
export function useBlockCommands(blockId: string) {
    const { panels, dispatch, setPopover } = useEditor();
    const { place } = useBlockActions();
    const found = findBlock(panels, blockId);

    return {
        duplicate: () => {
            const block = found?.panel.blocks[found.index];

            if (!found || !block) return;

            const copy = toDuplicate(block);

            if (place({ panelId: found.panel.id, index: found.index + 1 }, [copy])) setPopover(null);
        },
        remove: () => {
            dispatch({ type: 'removeBlock', blockId });
            setPopover(null);
        },
    };
}

/** The frame of a block's settings: its name, the fields, and Duplicate and Delete. */
function SettingsFrame({ title, blockId, children }: { title: string; blockId: string; children: ReactNode }) {
    const { setPopover } = useEditor();
    const { duplicate, remove } = useBlockCommands(blockId);

    return (
        <div className="flex max-h-[min(640px,80vh)] flex-col">
            <div className="flex items-center gap-2 border-b px-3.5 py-2.5">
                <p className="flex-1 text-sm font-semibold">{title}</p>
                <Button type="button" variant="ghost" size="icon" className="text-muted-foreground size-6" aria-label="Close" onClick={() => setPopover(null)}>
                    <X aria-hidden="true" />
                </Button>
            </div>
            <div className="flex flex-col gap-4 overflow-y-auto px-3.5 py-3">{children}</div>
            <div className="flex items-center gap-1.5 border-t px-2.5 py-2">
                <Button type="button" variant="ghost" size="sm" className="h-7 gap-1.5 px-2 text-xs" onClick={duplicate}>
                    <Copy aria-hidden="true" className="size-3.5" />
                    Duplicate
                </Button>
                <Button type="button" variant="ghost" size="sm" className="text-destructive hover:text-destructive h-7 gap-1.5 px-2 text-xs" onClick={remove}>
                    <Trash2 aria-hidden="true" className="size-3.5" />
                    Delete
                </Button>
                <span className="text-muted-foreground ml-auto text-[11px]">Esc to close</span>
            </div>
        </div>
    );
}

export interface SettingsProps<T extends Block> {
    block: T;
    panel: Panel;
    patch: (patch: BlockPatch) => void;
}

/** A Price or List block's settings, which change the block as they are set. */
export function BlockSettings({ blockId }: { blockId: string }) {
    const { panels, dispatch } = useEditor();
    const found = findBlock(panels, blockId);
    const block = found?.panel.blocks[found.index];

    if (!found || !block) return null;

    const patch = (next: BlockPatch) => dispatch({ type: 'patchBlock', blockId, patch: next });

    if (block.type === 'price')
        return (
            <SettingsFrame title="Price" blockId={blockId}>
                <PriceSettings block={block} panel={found.panel} patch={patch} />
            </SettingsFrame>
        );

    if (block.type === 'list')
        return (
            <SettingsFrame title="List" blockId={blockId}>
                <ListSettings block={block} panel={found.panel} patch={patch} />
            </SettingsFrame>
        );

    return null;
}
