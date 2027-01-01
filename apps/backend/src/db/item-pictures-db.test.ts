import type { Kysely } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase, SKIP_DB_TESTS, type TestDatabase } from '../testing/test-database.js';
import { up } from './migrations/016_item_pictures.js';

const GGG_ICON = 'https://web.poecdn.com/gen/image/made-up/unique.png';

describe.skipIf(SKIP_DB_TESTS)('the item pictures migration', () => {
    let test: TestDatabase;

    beforeAll(async () => {
        test = await createTestDatabase();
    });

    afterAll(async () => {
        await test.close();
    });

    it("clears the pictures on poe.ninja's host and leaves every other one alone", async () => {
        const icons: Record<string, string | null> = { ninja: 'https://assets.poe.ninja/poe2/items/a.webp', ggg: GGG_ICON, none: null };

        await test.db
            .insertInto('items')
            .values(Object.entries(icons).map(([name, icon]) => ({ game: 'poe2' as const, name, base_type: null, category: 'Currency', icon })))
            .execute();

        // Migrations are typed against an unknown schema, which the typed test database does not convert to on its own.
        await up(test.db as unknown as Kysely<unknown>);

        const rows = await test.db.selectFrom('items').select(['name', 'icon']).execute();

        expect(Object.fromEntries(rows.map((row) => [row.name, row.icon]))).toEqual({ ninja: null, ggg: GGG_ICON, none: null });
    });
});
