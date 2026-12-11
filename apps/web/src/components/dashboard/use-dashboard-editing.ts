import type { Dashboard } from '@poelens/shared';
import { useReducer, useState } from 'react';
import { toast } from 'sonner';
import { toCurrentDashboard, useSaveDashboard } from '@/lib/api/dashboards';
import { draftReducer, isDirty, toDraft, toSaved } from '@/lib/dashboard/editor';
import { GAME } from '@/lib/economy/use-economy-context';

/** Editing the panels' content in place, or arranging them on the grid. */
export type EditMode = 'content' | 'arrange';

interface EditState {
    mode: EditMode;
    /**
     * The dashboard as it was when the edit began. Done saves against this revision, not the live list's: that list
     * refetches on window focus, and a newer revision from another tab would turn Done into a silent overwrite.
     */
    base: Dashboard;
}

/**
 * Editing one dashboard: a draft that every change goes into, and Done, which saves it. A save refused because another
 * tab saved first leaves the draft in place and hands back the stored dashboard, so the user can reload or overwrite.
 */
export function useDashboardEditing(active: Dashboard, reload: () => void) {
    const save = useSaveDashboard(GAME);
    const [edit, setEdit] = useState<EditState | null>(null);
    const [draft, dispatch] = useReducer(draftReducer, active, toDraft);
    const [conflict, setConflict] = useState<Dashboard | undefined>(undefined);

    const begin = () => {
        dispatch({ type: 'reset', draft: toDraft(active) });
        setEdit({ mode: 'content', base: active });
    };

    const send = (revision: number) => {
        const saved = toSaved(draft);

        save.mutate(
            { id: active.id, revision, name: saved.name, panels: saved.panels },
            {
                onSuccess: () => {
                    setConflict(undefined);
                    setEdit(null);
                },
                onError: (error) => {
                    const current = toCurrentDashboard(error);

                    if (current) return setConflict(current);

                    toast.error('Could not save the dashboard. Your changes are still here.');
                },
            },
        );
    };

    return {
        edit,
        draft,
        dispatch,
        saving: save.isPending,
        conflict,
        begin,
        setMode: (mode: EditMode) => setEdit((previous) => previous && { ...previous, mode }),
        cancel: () => setEdit(null),
        done: () => (!edit || !isDirty(draft, edit.base) ? setEdit(null) : send(edit.base.revision)),
        overwrite: () => conflict && send(conflict.revision),
        reloadStored: () => {
            setConflict(undefined);
            setEdit(null);
            reload();
        },
    };
}
