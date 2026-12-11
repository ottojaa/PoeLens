import type { BlockType } from '@poelens/shared';
import { Heading, ListOrdered, Tags, Type, type LucideIcon } from 'lucide-react';
import { filterPicker } from '@/lib/dashboard/text-lines';
import { cn } from '@/lib/utils';
import { useEditor, type EditorPopover } from './editor-context';
import { useBlockActions } from './use-block-actions';

const ICONS: Record<BlockType, LucideIcon> = { price: Tags, list: ListOrdered, text: Type, heading: Heading };

/** The four block types as tiles, narrowed by what follows the "/" of the line. The line's keys move through them (see `useLineEditing`). */
export function BlockPicker({ picker }: { picker: Extract<EditorPopover, { kind: 'picker' }> }) {
    const { setPopover } = useEditor();
    const { pick } = useBlockActions();
    const entries = filterPicker(picker.filter);

    return (
        <div className="flex flex-col">
            <p className="text-muted-foreground px-3.5 pt-3 pb-2 text-xs font-semibold">
                {picker.filter ? 'Blocks matching “' + picker.filter + '”' : 'Add a block'}
            </p>
            {entries.length === 0 && <p className="text-muted-foreground px-3.5 pb-3 text-sm">No block type matches. Press Esc to keep it as text.</p>}
            <div role="listbox" aria-label="Block types" className="grid grid-cols-2 gap-2 px-3 pb-3">
                {entries.map((entry, index) => {
                    const Icon = ICONS[entry.type];
                    const selected = index === picker.selected;

                    return (
                        <button
                            key={entry.type}
                            type="button"
                            role="option"
                            aria-selected={selected}
                            // The caret stays in the line, which drives the picker from the keyboard.
                            onMouseDown={(event) => event.preventDefault()}
                            onMouseEnter={() => setPopover({ ...picker, selected: index })}
                            onClick={() => pick(entry.type, picker.anchorId, picker.target)}
                            className={cn(
                                'bg-card flex flex-col items-start gap-1 rounded-lg border p-2.5 text-left transition-colors',
                                selected ? 'border-primary bg-accent' : 'hover:border-input',
                            )}
                        >
                            <Icon aria-hidden="true" className="text-primary mb-1 size-4" />
                            <span className="text-sm font-semibold">{entry.label}</span>
                            <span className="text-muted-foreground text-xs leading-snug">{entry.description}</span>
                        </button>
                    );
                })}
            </div>
            <p className="text-muted-foreground border-t px-3.5 py-2 text-[11px]">Arrows to move · Enter to add · Esc to close</p>
        </div>
    );
}
