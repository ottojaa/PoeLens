import { LayoutDashboard, Move, Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import type { EditMode } from '../use-dashboard-editing';

/** The bar across the top while a dashboard is edited: what is edited, a line of help, Arrange, Add panel, and Cancel / Done. */
export function EditBar({
    name,
    mode,
    hint,
    canEdit,
    canAddPanel,
    saving,
    onMode,
    onAddPanel,
    onCancel,
    onDone,
}: {
    name: string;
    mode: EditMode;
    /** Replaces the usual line of help, e.g. when the window has been narrowed while editing. */
    hint?: string;
    /** Panels are edited and placed on the desktop grid only. */
    canEdit: boolean;
    canAddPanel: boolean;
    saving: boolean;
    onMode: (mode: EditMode) => void;
    onAddPanel: () => void;
    onCancel: () => void;
    onDone: () => void;
}) {
    const arranging = mode === 'arrange';

    return (
        <div className="bg-popover border-input flex flex-wrap items-center gap-x-3.5 gap-y-2 border-b px-4 py-2.5 md:px-6">
            <span className="flex items-center gap-2 text-sm font-semibold">
                <LayoutDashboard aria-hidden="true" className="text-primary size-4" />
                Editing {name}
            </span>
            <span className={hint ? 'text-muted-foreground text-[13px]' : 'text-muted-foreground hidden text-[13px] xl:inline'}>
                {hint ??
                    (arranging ? (
                        'Drag a panel by its top bar or resize it from the corner.'
                    ) : (
                        <>
                            Click into any panel to edit it. Type <kbd className="border-input rounded border px-1 font-mono text-xs">/</kbd> on an empty line
                            for blocks.
                        </>
                    ))}
            </span>
            <div className="ml-auto flex items-center gap-2">
                {canEdit && (
                    <Button
                        type="button"
                        variant="outline"
                        aria-pressed={arranging}
                        className={cn('gap-2', arranging && 'border-primary text-primary')}
                        onClick={() => onMode(arranging ? 'content' : 'arrange')}
                    >
                        <Move aria-hidden="true" />
                        Arrange
                    </Button>
                )}
                {canEdit && (
                    <Button type="button" variant="outline" className="gap-2" disabled={!canAddPanel} onClick={onAddPanel}>
                        <Plus aria-hidden="true" />
                        Add panel
                    </Button>
                )}
                <Button type="button" variant="outline" onClick={onCancel} disabled={saving}>
                    Cancel
                </Button>
                <Button type="button" onClick={onDone} disabled={saving}>
                    {saving ? 'Saving…' : 'Done'}
                </Button>
            </div>
        </div>
    );
}
