import { MAX_HEADING_LENGTH, type Block } from '@poelens/shared';
import { Check, Copy, Heading, Trash2, Type, type LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { findBlock } from '@/lib/dashboard/editor';
import { cn } from '@/lib/utils';
import { useBlockCommands } from './BlockSettings';
import { useEditor } from './editor-context';

/** A line of text as a heading, or a heading as a line of text, under the same id. */
function toTurned(block: Block, type: 'text' | 'heading'): Block | undefined {
    if (block.type === 'text' && type === 'heading')
        return { id: block.id, v: 1, type: 'heading', text: block.markdown.replace(/^#+\s*/, '').slice(0, MAX_HEADING_LENGTH) };

    if (block.type === 'heading' && type === 'text') return { id: block.id, v: 1, type: 'text', markdown: block.text };

    return undefined;
}

function MenuItem({ icon: Icon, danger, onSelect, children }: { icon: LucideIcon; danger?: boolean; onSelect: () => void; children: ReactNode }) {
    return (
        <button
            type="button"
            role="menuitem"
            onClick={onSelect}
            className={cn(
                'hover:bg-accent focus-visible:bg-accent flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm outline-none',
                danger && 'text-destructive',
            )}
        >
            <Icon aria-hidden="true" className="size-4" />
            <span className="flex-1">{children}</span>
        </button>
    );
}

/** The menu of a line of text or a heading: turn it into the other, duplicate it, delete it. */
export function BlockMenu({ blockId }: { blockId: string }) {
    const { panels, dispatch, setPopover, requestFocus } = useEditor();
    const { duplicate, remove } = useBlockCommands(blockId);
    const found = findBlock(panels, blockId);
    const block = found?.panel.blocks[found.index];

    if (!block) return null;

    const turn = (type: 'text' | 'heading') => {
        const turned = toTurned(block, type);

        setPopover(null);

        if (!turned) return;

        dispatch({ type: 'replaceBlock', blockId, blocks: [turned] });
        requestFocus(blockId);
    };

    return (
        <div role="menu" aria-label="Block" className="flex flex-col">
            <p className="text-muted-foreground px-2 pt-1 pb-1.5 text-[11px] font-semibold tracking-[0.08em] uppercase">Turn into</p>
            <MenuItem icon={Type} onSelect={() => turn('text')}>
                Text {block.type === 'text' && <Check aria-label="current" className="float-right size-4" />}
            </MenuItem>
            <MenuItem icon={Heading} onSelect={() => turn('heading')}>
                Heading {block.type === 'heading' && <Check aria-label="current" className="float-right size-4" />}
            </MenuItem>
            <div className="bg-border my-1 h-px" />
            <MenuItem icon={Copy} onSelect={duplicate}>
                Duplicate
            </MenuItem>
            <MenuItem icon={Trash2} danger onSelect={remove}>
                Delete
            </MenuItem>
        </div>
    );
}
