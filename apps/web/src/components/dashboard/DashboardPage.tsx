import { MAX_DASHBOARDS, type Dashboard, type DashboardsResponse, type Panel } from '@poelens/shared';
import { LayoutDashboard } from 'lucide-react';
import { useState } from 'react';
import { ErrorState } from '@/components/economy/states';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useCreateDashboard, useDashboardData, useDashboards, useDeleteDashboard, useReorderDashboards, useSaveDashboard } from '@/lib/api/dashboards';
import { newPanel } from '@/lib/dashboard/new-blocks';
import { GAME, useEconomyContext } from '@/lib/economy/use-economy-context';
import { DashboardGrid } from './DashboardGrid';
import { DashboardTabs } from './DashboardTabs';
import { ConflictDialog } from './edit/ConflictDialog';
import { EditBar } from './edit/EditBar';
import { EditorProvider, toTitleId, useEditor } from './editor/editor-context';
import { EditorLayer } from './editor/EditorLayer';
import { DeleteDialog, NameDialog } from './TabDialogs';
import { useDashboardEditing } from './use-dashboard-editing';
import { useGridTier } from './use-grid-tier';

/** Shown in place of the Edit button below 1024px, where a dashboard is only viewed. */
const EDIT_HINT = 'Edit on a wider screen';

type TabDialog = { kind: 'new' } | { kind: 'rename'; dashboard: Dashboard } | { kind: 'delete'; dashboard: Dashboard };

/** The dialogs the tabs open: a name for a new or renamed dashboard, and the confirmation of a delete. */
function TabDialogs({
    dialog,
    dashboards,
    onSelect,
    onClose,
}: {
    dialog: TabDialog | undefined;
    dashboards: readonly Dashboard[];
    onSelect: (id: string) => void;
    onClose: () => void;
}) {
    const create = useCreateDashboard(GAME);
    const save = useSaveDashboard(GAME);
    const remove = useDeleteDashboard(GAME);

    if (!dialog) return null;

    if (dialog.kind === 'delete') {
        const { dashboard } = dialog;

        return (
            <DeleteDialog
                name={dashboard.name}
                pending={remove.isPending}
                onClose={onClose}
                onConfirm={() =>
                    remove.mutate(dashboard.id, { onSuccess: () => (onSelect(dashboards.find((other) => other.id !== dashboard.id)?.id ?? ''), onClose()) })
                }
            />
        );
    }

    if (dialog.kind === 'rename') {
        const { dashboard } = dialog;

        return (
            <NameDialog
                title="Rename dashboard"
                submitLabel="Rename"
                initial={dashboard.name}
                pending={save.isPending}
                error={save.isError ? 'Could not rename it. Try again.' : undefined}
                onClose={onClose}
                onSubmit={(name) => save.mutate({ id: dashboard.id, revision: dashboard.revision, name, panels: dashboard.panels }, { onSuccess: onClose })}
            />
        );
    }

    return (
        <NameDialog
            title="New dashboard"
            submitLabel="Add"
            initial=""
            pending={create.isPending}
            error={create.isError ? 'Could not add it. Try again.' : undefined}
            onClose={onClose}
            onSubmit={(name) =>
                create.mutate(
                    { game: GAME, name },
                    {
                        onSuccess: (created) => {
                            onSelect(created.id);
                            onClose();
                        },
                    },
                )
            }
        />
    );
}

/** The empty page. `onAdd` is absent where the dashboard cannot be edited, and the tab row says so. */
function EmptyDashboard({ onAdd }: { onAdd?: () => void }) {
    return (
        <div className="text-muted-foreground flex flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-16 text-center">
            <LayoutDashboard aria-hidden="true" className="size-6" />
            <p className="text-foreground font-semibold">This dashboard is empty</p>
            <p className="text-sm">Panels hold the prices and notes you want in one place.</p>
            {onAdd && (
                <Button type="button" onClick={onAdd}>
                    Add a panel
                </Button>
            )}
        </div>
    );
}

function Dashboards({ list, reload }: { list: DashboardsResponse; reload: () => void }) {
    const { scope } = useEconomyContext();
    const canEdit = useGridTier() === 'desktop';
    const reorder = useReorderDashboards(GAME);
    const [activeId, setActiveId] = useState('');
    const [dialog, setDialog] = useState<TabDialog | undefined>(undefined);
    const active = list.dashboards.find((dashboard) => dashboard.id === activeId) ?? list.dashboards[0];

    if (!active) throw new Error('A dashboard list is never empty: the starter fills it');

    return (
        <DashboardView
            key={active.id}
            active={active}
            dashboards={list.dashboards}
            max={list.max}
            scope={scope}
            canEdit={canEdit}
            dialog={dialog}
            reload={reload}
            onSelect={setActiveId}
            onDialog={setDialog}
            onReorder={(ids) => reorder.mutate(ids)}
        />
    );
}

interface ViewProps {
    active: Dashboard;
    dashboards: readonly Dashboard[];
    max: number;
    scope: ReturnType<typeof useEconomyContext>['scope'];
    /** Dashboards are edited from 1024px only. */
    canEdit: boolean;
    dialog: TabDialog | undefined;
    reload: () => void;
    onSelect: (id: string) => void;
    onDialog: (dialog: TabDialog | undefined) => void;
    onReorder: (ids: string[]) => void;
}

type Editing = ReturnType<typeof useDashboardEditing>;

/** The edit bar, inside the editor so that Add panel can put the caret in the new panel's title. */
function EditingBar({ editing, canEdit }: { editing: Editing; canEdit: boolean }) {
    const { requestFocus } = useEditor();
    const { edit, draft, dispatch } = editing;

    if (!edit) return null;

    const addPanel = () => {
        const panel = newPanel(draft.panels);

        if (!panel) return;

        dispatch({ type: 'addPanel', panel });
        editing.setMode('content');
        requestFocus(toTitleId(panel.id));
    };

    return (
        <div className="sticky top-(--header-height) z-40 -mx-4 -mt-7 md:-mx-8">
            <EditBar
                name={draft.name}
                mode={edit.mode}
                hint={canEdit ? undefined : EDIT_HINT}
                canEdit={canEdit}
                canAddPanel={newPanel(draft.panels) !== undefined}
                saving={editing.saving}
                onMode={editing.setMode}
                onAddPanel={addPanel}
                onCancel={editing.cancel}
                onDone={editing.done}
            />
        </div>
    );
}

function DashboardView({ active, dashboards, max, scope, canEdit, dialog, reload, onSelect, onDialog, onReorder }: ViewProps) {
    const editing = useDashboardEditing(active, reload);
    const { edit, draft, dispatch } = editing;
    const panels: readonly Panel[] = edit ? draft.panels : active.panels;
    const data = useDashboardData(scope, panels, edit !== null).data?.blocks;
    const mode = !edit || !canEdit ? 'view' : edit.mode === 'arrange' ? 'layout' : 'content';

    return (
        <EditorProvider panels={panels} data={data} headerUnit={scope.unit} dispatch={dispatch}>
            <div className="flex flex-col gap-3.5">
                <EditingBar editing={editing} canEdit={canEdit} />
                <div className="flex items-end gap-3 border-b">
                    <DashboardTabs
                        dashboards={dashboards}
                        activeId={active.id}
                        locked={edit !== null}
                        canAdd={dashboards.length < max && dashboards.length < MAX_DASHBOARDS}
                        onSelect={onSelect}
                        onAdd={() => onDialog({ kind: 'new' })}
                        onReorder={onReorder}
                        onRename={(dashboard) => onDialog({ kind: 'rename', dashboard })}
                        onDelete={(dashboard) => onDialog({ kind: 'delete', dashboard })}
                    />
                    {!edit && canEdit && (
                        <Button type="button" variant="outline" className="mb-1.5 gap-2" onClick={editing.begin}>
                            <LayoutDashboard aria-hidden="true" />
                            Edit
                        </Button>
                    )}
                    {!edit && !canEdit && <span className="text-muted-foreground mb-2.5 ml-auto text-[13px]">{EDIT_HINT}</span>}
                </div>
                {panels.length === 0 && <EmptyDashboard onAdd={canEdit && !edit ? editing.begin : undefined} />}
                {panels.length > 0 && (
                    <DashboardGrid
                        panels={panels}
                        data={data}
                        mode={mode}
                        editing={edit !== null}
                        onLayout={(next) => dispatch({ type: 'layout', panels: next })}
                        onEditContent={canEdit ? () => (edit ? editing.setMode('content') : editing.begin()) : undefined}
                    />
                )}
                {mode === 'content' && <EditorLayer />}
                <ConflictDialog open={editing.conflict !== undefined} saving={editing.saving} onReload={editing.reloadStored} onOverwrite={editing.overwrite} />
                <TabDialogs dialog={dialog} dashboards={dashboards} onSelect={onSelect} onClose={() => onDialog(undefined)} />
            </div>
        </EditorProvider>
    );
}

function DashboardSkeleton() {
    return (
        <div className="flex flex-col gap-4" aria-busy="true">
            <Skeleton className="h-11 w-72" />
            <div className="grid gap-4 md:grid-cols-2">
                <Skeleton className="h-80" />
                <Skeleton className="h-80" />
            </div>
        </div>
    );
}

/** The home page: the signed-in user's dashboards as tabs, each a grid of panels that can be edited in place. */
export function DashboardPage() {
    const list = useDashboards(GAME);

    if (list.isError)
        return (
            <ErrorState
                title="Could not load your dashboards"
                message="Your dashboards did not load. Nothing on them has changed."
                onRetry={() => void list.refetch()}
            />
        );

    if (!list.data) return <DashboardSkeleton />;

    return <Dashboards list={list.data} reload={() => void list.refetch()} />;
}
