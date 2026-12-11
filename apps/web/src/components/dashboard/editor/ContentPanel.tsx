import type { Panel } from '@poelens/shared';
import { useDescribeAvailable } from '@/lib/api/describe';
import { DescribablePanel } from './describe/DescribablePanel';
import { EditablePanel } from './EditablePanel';

/** A panel edited in place, with "Describe a panel" for the one account the server offers it to. */
export function ContentPanel({ panel }: { panel: Panel }) {
    const describable = useDescribeAvailable(true);

    return describable ? <DescribablePanel panel={panel} fitContent={false} /> : <EditablePanel panel={panel} fitContent={false} />;
}
