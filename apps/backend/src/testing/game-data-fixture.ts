import type { RawTables, TableName } from '../collector/game-data/tables.js';

/**
 * Synthesised game tables and passive tree, shaped like the real ones but invented: made-up names and numbers, no row
 * taken from the game. Big enough to pass validation. The required level of gem level N is (N - 1) * 4, so tier 3
 * needs 8 and tier 13 needs 48; quest item level L gives the highest gem level whose requirement is at most L.
 *
 * Named rows the tests use:
 * - "Dusk Cleaver": skill, tier 3, dagger attack. "Umbral Rite": skill, tier 13, any martial weapon, spell.
 * - "Ember Banner": spirit, tier 4, plus a tier-0 item-granted copy of the same name. "Keen Edge I": support, tier 2.
 * - Quests: Act 1 "Fixture Road" (Uncut Skill Gem (Level 1), or a ring for Shadowy only), Act 1 "The Fixture Trail"
 *   (item level 16 → 5), Act 2 "Sand Test" (support), Act 3 "Vault Test" (44 → 12), Act 4 "Isle One" and "Isle Two"
 *   (50 → 13, one shared reward flag), Act 5 "Last Test" (60 → 16).
 * - Ascendancy "Nightblade" (class Shadowy) with the notable "Dark Bargain".
 */

type Row = Record<string, unknown>;

class TableBuilder {
    readonly tables = Object.fromEntries(
        (
            [
                'SkillGems',
                'GemEffects',
                'GemTags',
                'BaseItemTypes',
                'ItemClasses',
                'GrantedEffects',
                'ActiveSkills',
                'ActiveSkillWeaponRequirement',
                'WieldableClasses',
                'ClientStrings',
                'ItemExperienceTypes',
                'ItemExperiencePerLevel',
                'UncutGemTiers',
                'QuestRewards',
                'QuestRewardOffers',
                'Quest',
                'QuestFlags',
                'WorldAreas',
                'Characters',
            ] as TableName[]
        ).map((name) => [name, [] as Row[]]),
    ) as RawTables;

    /** Appends a row and returns its index, the way other tables refer to it. */
    add(table: TableName, row: Row): number {
        const rows = this.tables[table];

        rows.push({ _index: rows.length, ...row });

        return rows.length - 1;
    }
}

const CLASSES = [
    'Active Skill Gem',
    'Support Skill Gem',
    'UncutSkillGem_OLD',
    'UncutSkillGemStackable',
    'UncutSupportGem_OLD',
    'UncutSupportGemStackable',
    'UncutReservationGemStackable',
    'QuestItem',
    'Dagger',
    'Bow',
    'Ring',
];
const CLASS_NAMES: Record<string, string> = { Dagger: 'Daggers', Bow: 'Bows', Ring: 'Rings' };

interface GemSpec {
    name: string;
    tier: number;
    support?: boolean;
    tags: number[];
    weapon: number | null;
    progression?: number;
}

function addGem(b: TableBuilder, spec: GemSpec, index: number): void {
    const base = b.add('BaseItemTypes', { Id: `Metadata/Items/Gems/Fixture${index}`, ItemClass: spec.support ? 1 : 0, Name: spec.name, DropLevel: 1 });
    const skill = b.add('ActiveSkills', { Description: `[Hit|Hits] things: ${spec.name}.`, WeaponRequirements: spec.weapon });
    const granted = b.add('GrantedEffects', { ActiveSkill: spec.support ? null : skill });
    const effect = b.add('GemEffects', { GrantedEffect: granted, SupportText: spec.support ? 'Supports [Attack|attacks].' : '', GemTags: spec.tags });

    b.add('SkillGems', {
        BaseItemType: base,
        StrengthRequirementPercent: 0,
        DexterityRequirementPercent: 60,
        IntelligenceRequirementPercent: 40,
        GemType: spec.support ? 1 : 0,
        ItemExperienceType: spec.progression ?? 0,
        GemEffects: [effect],
        CraftingLevel: spec.tier,
    });
}

function addReferenceTables(b: TableBuilder): void {
    CLASSES.forEach((id) => b.add('ItemClasses', { Id: id, Name: CLASS_NAMES[id] ?? id }));
    ['attack', 'spell', 'persistent', 'dexterity', 'area', 'support'].forEach((id, index) =>
        b.add('GemTags', { Id: id, Name: ['[Attack]', '[Spell]', '[Persistent]', '', '[AoESkill|AoE]', '[SupportGem|Support]'][index] }),
    );
    b.add('WieldableClasses', { ItemClass: CLASSES.indexOf('Dagger') });
    b.add('WieldableClasses', { ItemClass: CLASSES.indexOf('Bow') });
    b.add('ClientStrings', { Text: 'Any [MartialWeapon|Martial Weapon]' });
    b.add('ActiveSkillWeaponRequirement', { WieldableClasses: [0], String: null });
    b.add('ActiveSkillWeaponRequirement', { WieldableClasses: [0, 1], String: 0 });
    b.add('ActiveSkillWeaponRequirement', { WieldableClasses: [1], String: null });
    b.add('ItemExperienceTypes', { Id: 'PoE2GemProgressionRegular' });
    b.add('ItemExperienceTypes', { Id: 'GemProgressionSingleLevel' });

    for (let level = 1; level <= 20; level += 1) b.add('ItemExperiencePerLevel', { ItemExperienceType: 0, ItemCurrentLevel: level, Level: (level - 1) * 4 });

    b.add('ItemExperiencePerLevel', { ItemExperienceType: 1, ItemCurrentLevel: 1, Level: 1 });
    b.add('Characters', { Name: 'Shadowy' });
    b.add('Characters', { Name: 'Warriorish' });
}

function addGems(b: TableBuilder, extraGems: string[]): void {
    const named: GemSpec[] = [
        { name: 'Dusk Cleaver', tier: 3, tags: [0, 4, 3], weapon: 0 },
        { name: 'Umbral Rite', tier: 13, tags: [1], weapon: 1 },
        { name: 'Ember Banner', tier: 0, tags: [0, 2], weapon: 1 },
        { name: 'Ember Banner', tier: 4, tags: [0, 2], weapon: 1 },
        { name: 'Keen Edge I', tier: 2, support: true, tags: [5, 0], weapon: null, progression: 1 },
        { name: '[DNT-UNUSED] Old Thing', tier: 1, tags: [0], weapon: null },
    ];
    const fillers = Array.from({ length: 320 }, (_, index): GemSpec => ({ name: `Filler Shot ${index + 1}`, tier: (index % 14) + 1, tags: [0], weapon: 2 }));

    [...named, ...extraGems.map((name): GemSpec => ({ name, tier: 2, tags: [1], weapon: null })), ...fillers].forEach((spec, index) => addGem(b, spec, index));
}

function addUncutGems(b: TableBuilder): Record<string, number> {
    const bases: Record<string, number> = {};
    const stackables: [string, number, number, number][] = [
        ['Uncut Skill Gem', CLASSES.indexOf('UncutSkillGemStackable'), 1, 20],
        ['Uncut Support Gem', CLASSES.indexOf('UncutSupportGemStackable'), 1, 5],
        ['Uncut Spirit Gem', CLASSES.indexOf('UncutReservationGemStackable'), 4, 20],
    ];

    for (const [name, itemClass, from, to] of stackables) {
        for (let level = from; level <= to; level += 1) {
            const base = b.add('BaseItemTypes', {
                Id: `Metadata/Items/Gems/Uncut${itemClass}x${level}`,
                ItemClass: itemClass,
                Name: `${name} (Level ${level})`,
                DropLevel: level * 4 + 1,
            });

            bases[`${name} (Level ${level})`] = base;
            b.add('UncutGemTiers', { ItemClass: itemClass, Tier: level, BaseItemTypes: base });
        }
    }

    bases['Uncut Skill Gem'] = b.add('BaseItemTypes', {
        Id: 'Metadata/Items/Gems/UncutOld',
        ItemClass: CLASSES.indexOf('UncutSkillGem_OLD'),
        Name: 'Uncut Skill Gem',
        DropLevel: 1,
    });
    bases['Uncut Support Gem'] = b.add('BaseItemTypes', {
        Id: 'Metadata/Items/Gems/UncutSupportOld',
        ItemClass: CLASSES.indexOf('UncutSupportGem_OLD'),
        Name: 'Uncut Support Gem',
        DropLevel: 1,
    });
    bases['Fixture Ring'] = b.add('BaseItemTypes', {
        Id: 'Metadata/Items/Rings/Fixture',
        ItemClass: CLASSES.indexOf('Ring'),
        Name: 'Fixture Ring',
        DropLevel: 1,
    });
    bases['Fixture Key'] = b.add('BaseItemTypes', {
        Id: 'Metadata/Items/Quest/Key',
        ItemClass: CLASSES.indexOf('QuestItem'),
        Name: 'Fixture Key',
        DropLevel: 1,
    });

    return bases;
}

function addQuest(b: TableBuilder, act: number, name: string, flag: string, rewards: { item: number; level: number; characters?: number[] }[]): void {
    const quest = b.add('Quest', { Id: name.replace(/\W/g, ''), Act: act, Name: name });
    const existing = b.tables.QuestFlags.find((row) => row['Id'] === flag);
    const flagIndex = existing ? (existing['_index'] as number) : b.add('QuestFlags', { Id: flag });
    const offer = b.add('QuestRewardOffers', { Id: name.replace(/\W/g, '') + 'Offer', QuestKey: quest, QuestFlag: flagIndex });

    rewards.forEach((reward, order) =>
        b.add('QuestRewards', { RewardOffer: offer, RewardOrder: order, Characters: reward.characters ?? [], Reward: reward.item, RewardLevel: reward.level }),
    );
}

function addCampaign(b: TableBuilder, bases: Record<string, number>): void {
    const skill = bases['Uncut Skill Gem'] as number;

    addQuest(b, 1, 'Fixture Road', 'RoadTaken', [
        { item: bases['Uncut Skill Gem (Level 1)'] as number, level: 1 },
        { item: bases['Fixture Ring'] as number, level: 5, characters: [0] },
        { item: bases['Fixture Key'] as number, level: 1 },
    ]);
    addQuest(b, 1, 'The Fixture Trail', 'TrailTaken', [{ item: skill, level: 16 }]);
    addQuest(b, 2, 'Sand Test', 'SandTaken', [{ item: bases['Uncut Support Gem'] as number, level: 10 }]);
    addQuest(b, 3, 'Vault Test', 'VaultTaken', [{ item: skill, level: 44 }]);
    addQuest(b, 4, 'Isle One', 'GenericTaken', [{ item: skill, level: 50 }]);
    addQuest(b, 4, 'Isle Two', 'GenericTaken', [{ item: skill, level: 50 }]);
    addQuest(b, 5, 'Last Test', 'LastTaken', [{ item: skill, level: 60 }]);

    for (let index = 1; index <= 20; index += 1)
        addQuest(b, (index % 6) + 1, `Errand ${index}`, `Errand${index}Taken`, [{ item: bases['Fixture Ring'] as number, level: index * 3 }]);

    for (let act = 1; act <= 6; act += 1) {
        b.add('WorldAreas', {
            Id: `G${act}_town`,
            Name: `Camp ${act}`,
            Act: act,
            IsTown: true,
            HasWaypoint: true,
            AreaLevel: act * 10,
            IsHideout: false,
            IsMapArea: false,
        });

        for (let n = 1; n <= 10; n += 1) {
            b.add('WorldAreas', {
                Id: `G${act}_${n}`,
                Name: `Fixture Vale ${act}-${n}`,
                Act: act,
                IsTown: false,
                HasWaypoint: n % 3 === 0,
                AreaLevel: (act - 1) * 10 + n,
                IsHideout: false,
                IsMapArea: false,
            });
        }
    }

    b.add('WorldAreas', { Id: 'G1_WorldMap', Name: 'Act 1', Act: 1, IsTown: false, HasWaypoint: false, AreaLevel: 1, IsHideout: false, IsMapArea: false });
    b.add('WorldAreas', {
        Id: 'HideoutFixture',
        Name: 'Fixture Hideout',
        Act: 1,
        IsTown: true,
        HasWaypoint: true,
        AreaLevel: 1,
        IsHideout: true,
        IsMapArea: false,
    });
}

/** A passive tree with 12 named ascendancies of 10 nodes each, and one unnamed placeholder. */
export function buildTree(): unknown {
    const classes = ['Shadowy', 'Warriorish', 'Witchy'].map((name, classIndex) => ({
        name,
        ascendancies: [
            ...Array.from({ length: 4 }, (_, index) => ({
                id: `${name}${index + 1}`,
                name: classIndex === 0 && index === 0 ? 'Nightblade' : `${name} Path ${index + 1}`,
            })),
            { id: `${name}X`, name: null },
        ],
    }));
    const nodes: Record<string, unknown> = { root: { name: 'Root' } };

    for (const playerClass of classes) {
        for (const ascendancy of playerClass.ascendancies.filter((entry) => entry.name)) {
            for (let index = 0; index < 10; index += 1) {
                const name = ascendancy.name === 'Nightblade' && index === 1 ? 'Dark Bargain' : `${ascendancy.name} Node ${index}`;

                nodes[`${ascendancy.id}-${index}`] = {
                    name: index === 0 ? ascendancy.name : name,
                    ascendancyId: ascendancy.id,
                    stats: index === 0 ? [] : [`[Poison|Poisons] last ${index}% longer\nGrants Skill: <underline>{Fixture Mark}`],
                    isNotable: index === 1,
                    isAscendancyStart: index === 0,
                };
            }
        }
    }

    return { classes, nodes, groups: {}, tree: 'Default' };
}

/** The synthesised tables. `extraGems` adds tier-2 spell gems, to tell two patches apart. */
export function buildTables(extraGems: string[] = []): RawTables {
    const b = new TableBuilder();

    addReferenceTables(b);
    addGems(b, extraGems);
    addCampaign(b, addUncutGems(b));

    return b.tables;
}
