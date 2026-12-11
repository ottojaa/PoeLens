import type { Block, BlockData } from '@poelens/shared';
import { isRuled } from '@/lib/dashboard/text-lines';
import { BlockFrame } from './BlockFrame';
import { HeadingBlockView } from './HeadingBlockView';
import { ListBlockView } from './ListBlockView';
import { PriceBlockView } from './PriceBlockView';
import { TextBlockView } from './TextBlockView';

/** A block's own view. `data` is its prices: undefined while they load, null when the block has none. */
export function BlockBody({ block, data, editing = false }: { block: Block; data: BlockData | null | undefined; editing?: boolean }) {
    switch (block.type) {
        case 'price':
            return <PriceBlockView block={block} data={data?.type === 'price' ? data : data === undefined ? undefined : null} />;
        case 'list':
            return <ListBlockView block={block} data={data?.type === 'list' ? data : data === undefined ? undefined : null} />;
        case 'text':
            return <TextBlockView block={block} editing={editing} />;
        case 'heading':
            return <HeadingBlockView block={block} />;
    }
}

/** One block of a panel, as it reads outside of editing. `previous` is the block above it, which decides whether a rule is drawn between them. */
export function BlockView({ block, data, previous }: { block: Block; data: BlockData | null | undefined; previous: Block | undefined }) {
    return (
        <BlockFrame type={block.type} ruled={isRuled(previous, block)}>
            <BlockBody block={block} data={data} />
        </BlockFrame>
    );
}
