import { describe, expect, it } from 'vitest';
import { toLines } from './describe';

describe('reading the streamed answer', () => {
    it('keeps an unfinished line for the next chunk and drops the blank heartbeat lines', () => {
        const first = toLines('{"type":"step","text":"a"}\n\n{"type":"st');

        expect(first).toEqual({ lines: ['{"type":"step","text":"a"}'], rest: '{"type":"st' });
        expect(toLines(first.rest + 'ep","text":"b"}\n')).toEqual({ lines: ['{"type":"step","text":"b"}'], rest: '' });
        expect(toLines('\n\n')).toEqual({ lines: [], rest: '' });
    });
});
