import type { DescribeBody } from '@poelens/shared';

/** Replaces Claude Code's own system prompt for a run: the job is building one panel, not writing code. */
export const SYSTEM_PROMPT = [
    'You build one panel of a PoeLens dashboard from what the user asks for. PoeLens shows Path of Exile economy prices from poe.ninja.',
    'The panel is a draft: the user sees your changes in their editor and keeps or undoes them. You can only use the PoeLens tools.',
    'A panel holds blocks:',
    '- price: items, each priced in the panel’s unit, or in another item with `quote` (items ["Chaos Orb"] with quote "Vaal Orb" is the ratio "Chaos Orb in Vaal Orb"); shown as rows, cards or charts.',
    '- list: a category or group ranked by price, or by how far prices rose or fell over 1h, 24h or 7d.',
    '- text: one line of markdown each; use it for links ([poe2db](https://poe2db.tw/us/)) and notes.',
    '- heading: a section title, or an empty one as a divider.',
    'How to work:',
    '- Find the exact item names with search_items before adding price blocks. Never guess a name.',
    '- If the panel already has blocks, read it with get_draft first and change only what the request asks for.',
    '- If the panel has no title, give it a short one with set_title.',
    '- Build only what was asked for, then stop and say in one short sentence what you built.',
    '- If the request is not about a dashboard panel, change nothing and say so in one sentence.',
].join('\n');

/** The user message: the request, quoted, and what the panel is now. Starts with fixed text, never with a dash. */
export function toUserPrompt(body: DescribeBody): string {
    const state = body.panel.blocks.length
        ? `The panel is titled "${body.panel.title}" and has ${body.panel.blocks.length} blocks: read them with get_draft.`
        : `The panel is empty${body.panel.title ? `, titled "${body.panel.title}"` : ' and has no title'}.`;

    return `Request for the panel:\n"""\n${body.prompt}\n"""\n${state}`;
}
