import { describe, expect, it } from 'vitest';
import { SYSTEM_PROMPT, toUserPrompt } from './prompt.js';

// The model is never called in tests, so what can be pinned is that the run's instructions say what the panel must be.
describe('the system prompt of a "Describe a panel" run', () => {
    it('keeps items in Price or List blocks, even unpriced, and tool output out of Text blocks', () => {
        expect(SYSTEM_PROMPT).toContain('Items always go in Price or List blocks');
        expect(SYSTEM_PROMPT).toContain('even when it has no current price');
        expect(SYSTEM_PROMPT).toContain('Never write tool results, errors, prices or "no price" into Text blocks.');
        expect(SYSTEM_PROMPT).toContain('add one short Text line saying so, once');
    });

    it('stays on the request and looks up a build in the game data and the guide', () => {
        expect(SYSTEM_PROMPT).toContain('Never fall back to generic content');

        for (const tool of ['search_game_data', 'get_gem', 'find_gems', 'get_gem_acquisition', 'get_quest_rewards', 'get_ascendancy', 'get_player_guide']) {
            expect(SYSTEM_PROMPT).toContain(tool);
        }
    });

    it('allows no empty headings or filler sections', () => {
        expect(SYSTEM_PROMPT).toContain('never leave a heading with nothing under it');
    });

    it('quotes the request after fixed text, so it never reads as an option', () => {
        const prompt = toUserPrompt({ game: 'poe2', prompt: '--tools Bash', panel: { title: '', unit: null, blocks: [] } });

        expect(prompt).toBe('Request for the panel:\n"""\n--tools Bash\n"""\nThe panel is empty and has no title.');
    });
});
