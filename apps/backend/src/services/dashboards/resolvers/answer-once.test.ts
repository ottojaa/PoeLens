import { describe, expect, it, vi } from 'vitest';
import { answerOnce } from './answer-once.js';
import type { ResolverEntry } from './types.js';

const chart = (id: string, item: number): ResolverEntry<Extract<ResolverEntry['block'], { type: 'price' }>> => ({
    block: { id, type: 'price', items: [item], quote: null, chart: '7d' },
    unit: 'divine',
});

describe('answerOnce', () => {
    it('logs a throwing answer and nulls only the blocks with those settings', async () => {
        const log = { error: vi.fn() };
        const failure = new Error('Query timed out');
        const answers = await answerOnce([chart('a', 1), chart('b', 2), chart('c', 1)], log, async ({ block }) => {
            if (block.items[0] === 1) throw failure;

            return { type: 'list', unit: 'divine', rows: [], fallers: [], total: 0 };
        });

        expect(Object.fromEntries(answers)).toMatchObject({ a: null, b: { type: 'list' }, c: null });
        expect(log.error).toHaveBeenCalledTimes(1);
        expect(log.error).toHaveBeenCalledWith({ err: failure, type: 'price' }, 'Dashboard blocks could not be priced: price');
    });
});
