import type { BlockType } from '@poelens/shared';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A grey stand-in for a line of text, `width` wide (any CSS width). */
function Bar({ width, className }: { width: string; className?: string }) {
    return <span className={cn('bg-input block h-1 shrink-0 rounded-sm', className)} style={{ width }} />;
}

/** A stand-in for an item's icon. */
function Dot({ className }: { className: string }) {
    return <span className={cn('block size-[9px] shrink-0 rounded-full', className)} />;
}

function Figure({ children, className }: { children: string; className?: string }) {
    return <span className={cn('text-[8px] leading-none font-bold', className)}>{children}</span>;
}

/** A tiny trend line, rising or falling. */
function Trend({ up }: { up: boolean }) {
    return (
        <svg width="22" height="9" viewBox="0 0 22 9" className={cn('shrink-0', up ? 'text-up' : 'text-down')}>
            <path d={up ? 'M1 8 L6 6 L10 7 L15 3 L21 1' : 'M1 2 L6 3 L10 2 L15 6 L21 8'} stroke="currentColor" fill="none" strokeWidth="1.5" />
        </svg>
    );
}

function Row({ children, className }: { children: ReactNode; className?: string }) {
    return <span className={cn('flex items-center gap-[5px]', className)}>{children}</span>;
}

/** A Price block in miniature: an item with its price, and one item priced in another. */
function PricePreview() {
    return (
        <>
            <Row>
                <Dot className="bg-chart-3" />
                <Bar width="34px" />
                <Figure className="ml-auto">232</Figure>
                <Trend up />
            </Row>
            <Row>
                <Dot className="bg-chart-4" />
                <Figure className="text-muted-foreground">=</Figure>
                <Dot className="bg-chart-1" />
                <Bar width="22px" />
                <Figure className="ml-auto">4.00</Figure>
                <Trend up={false} />
            </Row>
        </>
    );
}

const LIST_ROWS = [
    { width: '38px', change: '▲18%', up: true, tone: 'bg-chart-1' },
    { width: '30px', change: '▲12%', up: true, tone: 'bg-chart-2' },
    { width: '42px', change: '▼7%', up: false, tone: 'bg-chart-4' },
    { width: '26px', change: '▼5%', up: false, tone: 'bg-chart-5' },
] as const;

/** A List block in miniature: four ranked items with their change. */
function ListPreview() {
    return (
        <>
            {LIST_ROWS.map((row, index) => (
                <Row key={row.change} className="-my-[1.5px]">
                    <Figure className="text-muted-foreground w-1.5">{String(index + 1)}</Figure>
                    <span className={cn('block size-[7px] shrink-0 rotate-45 rounded-[2px]', row.tone)} />
                    <Bar width={row.width} />
                    <Figure className={cn('ml-auto', row.up ? 'text-up' : 'text-down')}>{row.change}</Figure>
                </Row>
            ))}
        </>
    );
}

/** A Text block in miniature: lines of text with a link in them. */
function TextPreview() {
    return (
        <>
            <Bar width="86%" />
            <Row>
                <Bar width="22%" />
                <Bar width="30%" className="bg-primary opacity-80" />
                <Bar width="28%" />
            </Row>
            <Bar width="62%" />
        </>
    );
}

/** A Heading in miniature: a section title over a rule, with the lines it heads. */
function HeadingPreview() {
    return (
        <>
            <Row>
                <span className="text-muted-foreground text-[8px] font-bold tracking-[0.1em]">SECTION</span>
                <span className="bg-input block h-px flex-1" />
            </Row>
            <Bar width="70%" className="opacity-60" />
            <Bar width="50%" className="opacity-60" />
        </>
    );
}

const PREVIEWS: Record<BlockType, () => ReactNode> = { price: PricePreview, list: ListPreview, text: TextPreview, heading: HeadingPreview };

/** A drawn sketch of what a block of this type looks like, for the block picker's tiles. Decoration only. */
export function BlockPreview({ type }: { type: BlockType }) {
    const Preview = PREVIEWS[type];

    return (
        <span
            aria-hidden="true"
            className="bg-secondary flex h-[58px] w-full flex-col justify-center gap-[5px] overflow-hidden rounded-md border px-2 py-[7px]"
        >
            <Preview />
        </span>
    );
}
