import { DescribeEventSchema, DescribeStatusSchema, type DescribeBody, type DescribeEvent } from '@poelens/shared';
import { useQuery } from '@tanstack/react-query';
import { ApiError, fetchApi, fetchStream } from './client';

/**
 * Whether "Describe a panel" is there for this account: the server answers only its configured owner, and 404 to
 * everyone else and wherever it is switched off. Asked once, while a dashboard is being edited.
 */
export function useDescribeAvailable(enabled: boolean): boolean {
    const status = useQuery({
        queryKey: ['describe-status'],
        queryFn: async () => {
            try {
                return (await fetchApi('/describe', DescribeStatusSchema)).available;
            } catch (error) {
                if (error instanceof ApiError && error.status === 404) return false;

                throw error;
            }
        },
        enabled,
        staleTime: Infinity,
        retry: false,
    });

    return status.data === true;
}

/** Splits streamed text into whole lines and the unfinished rest. Blank lines (the server's heartbeat) are dropped. */
export function toLines(buffer: string): { lines: string[]; rest: string } {
    const parts = buffer.split('\n');
    const rest = parts.pop() ?? '';

    return { lines: parts.filter((line) => line.trim() !== ''), rest };
}

/**
 * Asks the server to build a panel and hands each event to `onEvent` as it arrives (steps, then the result). Aborting
 * `signal` stops Claude on the server. Answers the last event: `done`, or `failed` (also when the stream ends early).
 */
export async function streamDescribe(body: DescribeBody, signal: AbortSignal, onEvent: (event: DescribeEvent) => void): Promise<DescribeEvent> {
    const response = await fetchStream('/describe', { method: 'POST', json: body, signal });
    const reader = response.body?.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let last: DescribeEvent | undefined;

    while (reader) {
        const { done, value } = await reader.read();

        if (done) break;

        const { lines, rest } = toLines(buffer + decoder.decode(value, { stream: true }));

        buffer = rest;

        for (const line of lines) {
            last = DescribeEventSchema.parse(JSON.parse(line));
            onEvent(last);
        }
    }

    if (last && last.type !== 'step') return last;

    return { type: 'failed', message: 'The answer stopped before Claude finished. Try again.' };
}
