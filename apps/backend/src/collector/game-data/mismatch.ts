import { TABLE_SCHEMAS, type TableName } from './tables.js';
import type { GameData } from './types.js';

/** A kind of stored game data: gems, quest rewards, areas and so on. */
export type GameDataKind = keyof GameData;

/**
 * A game table whose rows are longer or shorter than dat-schema says. dat-schema lags a patch by days or weeks, and
 * until it catches up the columns after the first changed one are read at the wrong offsets: the values can be wrong
 * without failing validation.
 */
export interface RowLengthMismatch {
    table: TableName;
    /** Bytes per row in the game's file. */
    fileBytes: number;
    /** Bytes per row by the schema. */
    schemaBytes: number;
}

/** What a snapshot stores per mismatched table: the mismatch, and the stored data read through that table. */
export interface StoredMismatch extends RowLengthMismatch {
    affects: GameDataKind[];
}

const GEM_TABLES: TableName[] = [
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
];
const UNCUT_GEM_TABLES: TableName[] = ['UncutGemTiers', 'ItemClasses', 'BaseItemTypes'];
// Level requirements keep only the progressions gems use, so they also depend on the gem tables.
const LEVEL_TABLES: TableName[] = [...GEM_TABLES, 'ItemExperiencePerLevel'];

/**
 * The game tables each kind of data is extracted from (see the extract-*.ts files), including the data it is derived
 * from: quest rewards infer gem levels from the level table and take stackable gem levels from the uncut gems.
 */
export const SOURCE_TABLES: Record<GameDataKind, TableName[]> = {
    gems: GEM_TABLES,
    levelRequirements: LEVEL_TABLES,
    uncutGems: UNCUT_GEM_TABLES,
    questRewards: ['QuestRewards', 'QuestRewardOffers', 'Quest', 'QuestFlags', 'Characters', ...LEVEL_TABLES, ...UNCUT_GEM_TABLES],
    areas: ['WorldAreas'],
    // From GGG's passive tree export, not the game tables.
    ascendancyNodes: [],
    baseItems: ['BaseItemTypes'],
};

export function toStoredMismatch(mismatch: RowLengthMismatch): StoredMismatch {
    const affects = (Object.keys(SOURCE_TABLES) as GameDataKind[]).filter((kind) => SOURCE_TABLES[kind].includes(mismatch.table));

    return { ...mismatch, affects };
}

/** The load warning: "QuestRewards: rows are 224 bytes, the schema says 208". */
export function toMismatchWarning(mismatch: RowLengthMismatch): string {
    return `${mismatch.table}: rows are ${mismatch.fileBytes} bytes, the schema says ${mismatch.schemaBytes}`;
}

/** The mismatch a warning from `toMismatchWarning` describes, or null for any other warning. */
export function fromMismatchWarning(warning: string): RowLengthMismatch | null {
    const match = /^(\w+): rows are (\d+) bytes, the schema says (\d+)$/.exec(warning);
    const table = match?.[1];

    if (!match || !table || !(table in TABLE_SCHEMAS)) return null;

    return { table: table as TableName, fileBytes: Number(match[2]), schemaBytes: Number(match[3]) };
}
