import type { Kysely } from 'kysely';
import type { Database } from '../db/schema.js';

/** Whether the user is the one account "Describe a panel" is for: active, with the configured email (both lower-cased). */
export async function isDescribeOwner(db: Kysely<Database>, userId: string, ownerEmail: string): Promise<boolean> {
    const user = await db.selectFrom('users').select('email').where('id', '=', userId).where('is_active', '=', true).executeTakeFirst();

    return user?.email === ownerEmail;
}
