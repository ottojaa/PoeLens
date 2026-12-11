import { describe, expect, it } from 'vitest';
import { buildTables, buildTree } from '../../testing/game-data-fixture.js';
import { inferGemLevel } from './extract-campaign.js';
import { toPlainText } from './extract-gems.js';
import { extractGameData } from './extract.js';
import { parseTables, type RawTables } from './tables.js';
import { toAscendancyNodes } from './tree.js';
import type { GameData } from './types.js';
import { MINIMUM_COUNTS, validateGameData } from './validate.js';

function extract(raw: RawTables = buildTables(), tree: unknown = buildTree()): GameData {
    const parsed = parseTables(raw);
    const ascendancy = toAscendancyNodes(tree);

    if ('problems' in parsed) throw new Error(parsed.problems.join('; '));

    if ('problems' in ascendancy) throw new Error(ascendancy.problems.join('; '));

    return extractGameData(parsed.tables, ascendancy.nodes);
}

describe('toPlainText', () => {
    it('reads the game markup as a player would', () => {
        expect(toPlainText('[Trigger|Triggering] on [Hit] with <underline>{Fixture Mark}')).toBe('Triggering on Hit with Fixture Mark');
    });
});

describe('extractGameData', () => {
    const data = extract();
    const gem = (name: string) => data.gems.filter((row) => row.name === name);

    it('takes the tier from CraftingLevel, the weapon from the active skill and only the named tags', () => {
        expect(gem('Dusk Cleaver')).toEqual([
            expect.objectContaining({
                kind: 'skill',
                tier: 3,
                weaponRequirement: 'Daggers',
                weaponClasses: ['Daggers'],
                tags: ['Attack', 'AoE'],
                dexPct: 60,
                intPct: 40,
            }),
        ]);
        expect(gem('Umbral Rite')[0]).toMatchObject({ tier: 13, weaponRequirement: 'Any Martial Weapon', weaponClasses: ['Daggers', 'Bows'] });
        expect(gem('Dusk Cleaver')[0]?.description).toBe('Hits things: Dusk Cleaver.');
    });

    it('calls persistent gems spirit gems and support-type gems supports, and leaves placeholders out', () => {
        expect(gem('Ember Banner').map((row) => [row.kind, row.tier])).toEqual([
            ['spirit', 0],
            ['spirit', 4],
        ]);
        expect(gem('Keen Edge I')[0]).toMatchObject({ kind: 'support', progression: 'GemProgressionSingleLevel', supportText: 'Supports attacks.' });
        expect(data.gems.some((row) => row.name.startsWith('[DNT'))).toBe(false);
    });

    it('keeps the level tables of the progressions the gems use', () => {
        const regular = data.levelRequirements.filter((row) => row.progression === 'PoE2GemProgressionRegular');

        expect(regular).toHaveLength(20);
        expect(regular.find((row) => row.gemLevel === 13)?.requiredLevel).toBe(48);
    });

    it('lists quest rewards in campaign order, with stackable levels read and old uncut-gem levels inferred', () => {
        const uncut = data.questRewards.filter((reward) => reward.kind !== 'item');

        expect(uncut.map((reward) => [reward.act, reward.quest, reward.kind, reward.itemLevel, reward.gemLevel, reward.gemLevelInferred])).toEqual([
            [1, 'Fixture Road', 'uncut_skill', 1, 1, false],
            [1, 'The Fixture Trail', 'uncut_skill', 16, 5, true],
            [2, 'Sand Test', 'uncut_support', 10, null, false],
            [3, 'Vault Test', 'uncut_skill', 44, 12, true],
            [4, 'Isle One', 'uncut_skill', 50, 13, true],
            [4, 'Isle Two', 'uncut_skill', 50, 13, true],
            [5, 'Last Test', 'uncut_skill', 60, 16, true],
        ]);
        expect(data.questRewards.find((reward) => reward.name === 'Fixture Ring' && reward.quest === 'Fixture Road')?.classRestriction).toEqual(['Shadowy']);
        expect(data.questRewards.some((reward) => reward.name === 'Fixture Key')).toBe(false);
    });

    it('keeps stackable uncut gems with their drop levels, and campaign areas only', () => {
        expect(data.uncutGems.find((row) => row.kind === 'uncut_skill' && row.gemLevel === 3)).toEqual({
            kind: 'uncut_skill',
            gemLevel: 3,
            name: 'Uncut Skill Gem (Level 3)',
            dropLevel: 13,
        });
        expect(data.areas).toHaveLength(66);
        expect(data.areas.some((area) => area.areaId === 'G1_WorldMap' || area.areaId === 'HideoutFixture')).toBe(false);
    });

    it('takes named ascendancies from the tree, with plain-text stats split per line', () => {
        const bargain = data.ascendancyNodes.find((node) => node.name === 'Dark Bargain');

        expect(bargain).toMatchObject({
            className: 'Shadowy',
            ascendancy: 'Nightblade',
            isNotable: true,
            stats: ['Poisons last 1% longer', 'Grants Skill: Fixture Mark'],
        });
        expect(new Set(data.ascendancyNodes.map((node) => node.ascendancy)).size).toBe(12);
    });

    it('passes validation', () => {
        expect(validateGameData(data, null)).toEqual([]);
    });
});

describe('inferGemLevel', () => {
    const levels = [1, 2, 3].map((gemLevel) => ({ progression: 'x', gemLevel, requiredLevel: (gemLevel - 1) * 4 }));

    it('is the highest gem level the item level reaches', () => {
        expect(inferGemLevel(4, levels)).toBe(2);
        expect(inferGemLevel(7, levels)).toBe(2);
        expect(inferGemLevel(100, levels)).toBe(3);
    });
});

describe('validateGameData', () => {
    const data = extract();

    it('refuses a load whose columns read as garbage', () => {
        const shifted = { ...data, gems: data.gems.map((gem) => ({ ...gem, tier: gem.tier * 1000 })) };

        expect(validateGameData(shifted, null)).toContain('Gem tiers out of range');
    });

    it('refuses a load that is too small, or much smaller than the current snapshot', () => {
        expect(validateGameData({ ...data, areas: data.areas.slice(0, 10) }, null)).toContain(`Too few areas: 10, expected at least ${MINIMUM_COUNTS.areas}`);
        expect(validateGameData(data, { ...MINIMUM_COUNTS, gems: 1_000 })).toContain(`gems fell from 1000 to ${data.gems.length}`);
    });

    it('refuses level tables out of order', () => {
        const levels = data.levelRequirements.map((row) => (row.gemLevel === 5 ? { ...row, requiredLevel: 99 } : row));

        expect(validateGameData({ ...data, levelRequirements: levels }, null)).toContain('Required levels out of range or out of order');
    });

    it('refuses tables whose columns changed type', () => {
        const raw = buildTables();
        const broken = { ...raw, SkillGems: raw.SkillGems.map((row) => ({ ...row, CraftingLevel: 'three' })) };
        const parsed = parseTables(broken);

        expect('problems' in parsed && parsed.problems[0]).toMatch(/^Table SkillGems does not match: 0\.CraftingLevel/);
    });
});
