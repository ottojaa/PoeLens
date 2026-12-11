import { z } from 'zod';

/**
 * The game tables the extraction reads, and the columns it reads from each: one Zod schema per table, whose keys are
 * the columns. A column the schema renamed, or whose type changed, fails here and the load is refused.
 * Column names are dat-schema's (`dat-schema/poe2/_Core.gql`); foreign keys are row numbers into the named table.
 */

const int = z.number().int();
const text = z.string();
const flag = z.boolean();
/** A row number in another table, or null. */
const key = z.number().int().nonnegative().nullable();
const keys = z.array(key);

export const TABLE_SCHEMAS = {
    SkillGems: z.object({
        BaseItemType: key,
        StrengthRequirementPercent: int,
        DexterityRequirementPercent: int,
        IntelligenceRequirementPercent: int,
        /** 0 active, 1 support, 2 meta (the GemTypes enumeration). */
        GemType: int,
        ItemExperienceType: key,
        GemEffects: keys,
        /** The gem's tier. (`Tier` is 0 for every gem in 1.0.) */
        CraftingLevel: int,
    }),
    GemEffects: z.object({ GrantedEffect: key, SupportText: text, GemTags: keys }),
    GemTags: z.object({ Id: text, Name: text }),
    BaseItemTypes: z.object({ Id: text, ItemClass: key, Name: text, DropLevel: int }),
    ItemClasses: z.object({ Id: text, Name: text }),
    GrantedEffects: z.object({ ActiveSkill: key }),
    ActiveSkills: z.object({ Description: text, WeaponRequirements: key }),
    ActiveSkillWeaponRequirement: z.object({ WieldableClasses: keys, String: key }),
    WieldableClasses: z.object({ ItemClass: key }),
    ClientStrings: z.object({ Text: text }),
    ItemExperienceTypes: z.object({ Id: text }),
    /** The character level a gem level needs, per gem progression. */
    ItemExperiencePerLevel: z.object({ ItemExperienceType: key, ItemCurrentLevel: int, Level: int }),
    /** The stackable uncut gems, one base item per kind and level. */
    UncutGemTiers: z.object({ ItemClass: key, Tier: int, BaseItemTypes: key }),
    QuestRewards: z.object({ RewardOffer: key, RewardOrder: int, Characters: keys, Reward: key, RewardLevel: int }),
    QuestRewardOffers: z.object({ Id: text, QuestKey: key, QuestFlag: key }),
    Quest: z.object({ Id: text, Act: int, Name: text }),
    QuestFlags: z.object({ Id: text }),
    WorldAreas: z.object({ Id: text, Name: text, Act: int, IsTown: flag, HasWaypoint: flag, AreaLevel: int, IsHideout: flag, IsMapArea: flag }),
    Characters: z.object({ Name: text }),
};

export type TableName = keyof typeof TABLE_SCHEMAS;

type Row<T extends z.ZodObject<z.ZodRawShape>> = z.infer<T> & { _index: number };

export type Tables = { [Name in TableName]: Row<(typeof TABLE_SCHEMAS)[Name]>[] };

/** What a source returns: each table's rows, with only the columns asked for (plus `_index`). */
export type RawTables = Record<TableName, Record<string, unknown>[]>;

export interface TableSpec {
    name: TableName;
    columns: string[];
}

export const TABLE_SPECS: TableSpec[] = (Object.keys(TABLE_SCHEMAS) as TableName[]).map((name) => ({
    name,
    columns: Object.keys(TABLE_SCHEMAS[name].shape),
}));

const INDEXED = z.object({ _index: z.number().int().nonnegative() });

/** Checks every row of every table against its schema. Returns the tables, or the first problem in each table that has one. */
export function parseTables(raw: RawTables): { tables: Tables } | { problems: string[] } {
    const problems: string[] = [];
    const tables: Partial<Record<TableName, unknown[]>> = {};

    for (const name of Object.keys(TABLE_SCHEMAS) as TableName[]) {
        const parsed = z.array(TABLE_SCHEMAS[name].merge(INDEXED)).safeParse(raw[name]);

        if (parsed.success) {
            tables[name] = parsed.data;
            continue;
        }

        const issue = parsed.error.issues[0];

        problems.push(`Table ${name} does not match: ${issue?.path.join('.')} ${issue?.message}`);
    }

    return problems.length ? { problems } : { tables: tables as Tables };
}
