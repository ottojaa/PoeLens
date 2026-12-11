import type { Block, BlockType } from '@poelens/shared';

/** The longest "/…" a line can hold and still be filtering the block picker rather than text that starts with a slash. */
const MAX_PICKER_FILTER = 24;

/** What typing a whole line turns it into, as in Notion: "# " a heading, "---" a divider. */
export function toLineShortcut(text: string): 'heading' | 'divider' | null {
    if (text === '# ' || text === '## ' || text === '### ') return 'heading';

    return text === '---' ? 'divider' : null;
}

/** The block picker's filter while a line reads "/…", or null when the line is just text. */
export function toPickerFilter(text: string): string | null {
    if (!text.startsWith('/') || text.includes('\n') || text.length > MAX_PICKER_FILTER) return null;

    return text.slice(1);
}

/** Whether a rule is drawn above a block: never at the top, under or above a heading, or between two lines of text. */
export function isRuled(previous: Pick<Block, 'type'> | undefined, block: Pick<Block, 'type'>): boolean {
    if (!previous || previous.type === 'heading' || block.type === 'heading') return false;

    return !(previous.type === 'text' && block.type === 'text');
}

export interface PickerEntry {
    type: BlockType;
    label: string;
    description: string;
    /** Other words a filter can start with to find the entry. */
    keywords: readonly string[];
}

/** The four blocks the picker offers, in its order. */
export const PICKER_ENTRIES: readonly PickerEntry[] = [
    { type: 'price', label: 'Price', description: 'Items as rows, cards or a chart, priced in anything', keywords: ['item', 'rate', 'pair', 'chart', 'card'] },
    {
        type: 'list',
        label: 'List',
        description: 'A category ranked by price, risers or fallers',
        keywords: ['rank', 'top', 'risers', 'fallers', 'movers', 'table'],
    },
    { type: 'text', label: 'Text', description: 'Notes and links, with markdown', keywords: ['note', 'markdown', 'paragraph', 'write'] },
    { type: 'heading', label: 'Heading', description: 'A section title, or a divider', keywords: ['title', 'section', 'divider'] },
];

/** The picker entries whose name, or one of whose keywords, starts with the filter. */
export function filterPicker(filter: string): PickerEntry[] {
    const wanted = filter.trim().toLowerCase();

    return PICKER_ENTRIES.filter((entry) => [entry.label.toLowerCase(), ...entry.keywords].some((word) => word.startsWith(wanted)));
}

const PICKER_STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 };

/** The picker's selection after an arrow key, in its grid of two columns; undefined for any other key. */
export function toPickerSelection(key: string, selected: number, count: number): number | undefined {
    const step = PICKER_STEP[key];

    if (step === undefined || count === 0) return undefined;

    return (((selected + step) % count) + count) % count;
}
