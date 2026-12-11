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
        expect(toStepText(call('search_game_data', { query: 'Blade of Night' }))).toBe('Looking up “Blade of Night” in the game data');
        expect(toStepText(call('get_gem', { name: 'Blade of Night' }))).toBe('Reading the gem “Blade of Night”');
        expect(toStepText(call('get_ascendancy', { name: 'Assassin' }))).toBe('Reading the ascendancy “Assassin”');
        expect(toStepText(call('get_quest_rewards', { act: 2 }))).toBe('Reading the quest rewards of act 2');
        expect(toStepText(call('get_player_guide', { topic: 'levelling' }))).toBe('Reading the player guide on levelling');
        expect(toStepText(call('get_player_guide'))).toBe('Reading the player guide');
    });

    it('has nothing to say about other requests or unknown tools', () => {
        expect(toStepText({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).toBeNull();
        expect(toStepText(call('no_such_tool'))).toBeNull();
        expect(toStepText('garbage')).toBeNull();
    });
});
