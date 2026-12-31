import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';
import { up } from './migrations/013_repair_item_icons.js';

const NINJA_ICON = 'https://assets.poe.ninja/poe2/items/stackablecurrency/currencymodvalues.webp';
const GGG_ICON = 'https://web.poecdn.com/gen/image/abc/CurrencyModValues.png';

describe.skipIf(SKIP_DB_TESTS)('the item picture repair', () => {
    let test: TestDatabase;

    beforeAll(async () => {
        test = await createTestDatabase();
    });

    afterAll(async () => {
        await test.close();
    });

    it('strips the doubled host and leaves every other picture alone, however often it runs', async () => {
        const icons: Record<string, string | null> = {
            doubled: 'https://web.poecdn.com' + NINJA_ICON,
            ggg: GGG_ICON,
            ninja: NINJA_ICON,
            none: null,
        };

        await test.db
            .insertInto('items')
            .values(Object.entries(icons).map(([name, icon]) => ({ game: 'poe2' as const, name, base_type: null, category: 'Currency', icon })))
            .execute();

        // Migrations are typed against an unknown schema, which the typed test database does not convert to on its own.
        const db = test.db as unknown as Kysely<unknown>;

        await up(db);
        await up(db);

        const rows = await test.db.selectFrom('items').select(['name', 'icon']).execute();

        expect(Object.fromEntries(rows.map((row) => [row.name, row.icon]))).toEqual({ ...icons, doubled: NINJA_ICON });
    });
});
