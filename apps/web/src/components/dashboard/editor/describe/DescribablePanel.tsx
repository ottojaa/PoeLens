import type { Panel } from '@poelens/shared';
import { Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu';
import { EditablePanel } from '../EditablePanel';
import { DescribeSlot } from './DescribeSlot';
import { useDescribe } from './use-describe';

/** Whether a panel holds anything: the editor's empty lines of text do not count. */
const hasContent = (panel: Panel) => panel.blocks.some((block) => block.type !== 'text' || block.markdown.trim() !== '');

/**
 * A panel being edited, with "Describe a panel": the box at the top of its body, ✦ in its header and "Describe a
 * change…" in its menu. Only shown to the account the server runs Claude for.
 */
export function DescribablePanel({ panel, fitContent }: { panel: Panel; fitContent: boolean }) {
    const describe = useDescribe(panel);
    const working = describe.state.kind === 'working';

    return (
        <EditablePanel
            panel={panel}
            fitContent={fitContent}
            slot={<DescribeSlot describe={describe} hasContent={hasContent(panel)} />}
            headerAction={
                <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="text-muted-foreground size-7 shrink-0"
                    aria-label="Describe a change"
                    title="Describe a change"
                    disabled={working}
                    onClick={describe.open}
                >
                    <Sparkles aria-hidden="true" />
                </Button>
            }
            menuItems={
                <>
                    <DropdownMenuItem disabled={working} onSelect={describe.open}>
                        <Sparkles aria-hidden="true" />
                        Describe a change…
                    </DropdownMenuItem>
                    <DropdownMenuSeparator />
                </>
            }
        />
    );
}
