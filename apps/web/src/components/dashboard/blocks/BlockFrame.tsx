import type { BlockType } from '@poelens/shared';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

const SPACING: Record<BlockType, string> = { heading: 'pt-3 pb-1', text: 'py-1', price: 'py-2.5', list: 'py-2.5' };

/** The shared spacing and divider of every block: a rule above it unless `isRuled` says otherwise. */
export function BlockFrame({ type, ruled, children }: { type: BlockType; ruled: boolean; children: ReactNode }) {
    return <div className={cn('relative px-3', SPACING[type], ruled && 'border-border border-t')}>{children}</div>;
}
