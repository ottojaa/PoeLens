import { describe, expect, it } from 'vitest';
import { fromMismatchWarning, SOURCE_TABLES, toMismatchWarning, toStoredMismatch } from './mismatch.js';
import { TABLE_SCHEMAS, type TableName } from './tables.js';

describe('row-length mismatches', () => {
    it('names the data read through a table, including data derived from it', () => {
        expect(toStoredMismatch({ table: 'QuestRewards', fileBytes: 224, schemaBytes: 208 }).affects).toEqual(['questRewards']);
        expect(toStoredMismatch({ table: 'WorldAreas', fileBytes: 1, schemaBytes: 2 }).affects).toEqual(['areas']);
        expect(toStoredMismatch({ table: 'ItemExperiencePerLevel', fileBytes: 1, schemaBytes: 2 }).affects).toEqual(['levelRequirements', 'questRewards']);
        expect(toStoredMismatch({ table: 'BaseItemTypes', fileBytes: 1, schemaBytes: 2 }).affects).toEqual([
            'gems',
            'levelRequirements',
            'uncutGems',
            'questRewards',
            'baseItems',
        ]);
    });

    it('maps every table the load reads to some data', () => {
        const mapped = new Set(Object.values(SOURCE_TABLES).flat());

        expect((Object.keys(TABLE_SCHEMAS) as TableName[]).filter((table) => !mapped.has(table))).toEqual([]);
    });

    it('reads a mismatch back from its warning, and nothing from any other text', () => {
        const mismatch = { table: 'QuestRewards' as const, fileBytes: 224, schemaBytes: 208 };

        expect(toMismatchWarning(mismatch)).toBe('QuestRewards: rows are 224 bytes, the schema says 208');
        expect(fromMismatchWarning(toMismatchWarning(mismatch))).toEqual(mismatch);
        expect(fromMismatchWarning('NotATable: rows are 224 bytes, the schema says 208')).toBeNull();
        expect(fromMismatchWarning('Something else looked off')).toBeNull();
    });
});
