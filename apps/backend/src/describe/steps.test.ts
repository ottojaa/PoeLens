import { describe, expect, it } from 'vitest';
import { toStepText } from './steps.js';

const call = (name: string, args: Record<string, unknown> = {}) => ({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } });

describe('progress lines', () => {
    it('says in words what each tool call does', () => {
        expect(toStepText(call('search_items', { query: 'Chaos Orb' }))).toBe('Finding “Chaos Orb”');
        expect(toStepText(call('add_blocks', { blocks: [{ type: 'price' }, { type: 'price' }] }))).toBe('Adding 2 Price blocks');
        expect(toStepText(call('add_blocks', { blocks: [{ type: 'heading' }, { type: 'text' }, { type: 'text' }] }))).toBe(
            'Adding a Heading block and 2 Text blocks',
        );
        expect(toStepText(call('set_title', { title: 'Ratios' }))).toBe('Naming the panel “Ratios”');
        expect(toStepText(call('get_prices', { items: ['Divine Orb', 'Exalted Orb'] }))).toBe('Checking the prices of Divine Orb, Exalted Orb');
    });

    it('has nothing to say about other requests or unknown tools', () => {
        expect(toStepText({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).toBeNull();
        expect(toStepText(call('no_such_tool'))).toBeNull();
        expect(toStepText('garbage')).toBeNull();
    });
});
