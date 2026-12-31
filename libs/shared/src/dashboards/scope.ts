import { z } from 'zod';
import { toCategoryLabel, type Category, type CategoryGroup } from '../domain/categories.js';

export const SCOPE_GROUPS = ['all', 'economy', 'uniques'] as const;

/** The most categories a scope can list: well above what any game has, since new ones are added as they appear. */
const MAX_SCOPE_CATEGORIES = 100;

/** Which categories a movers or screener block looks over: a whole group, or a list of categories. */
export const ScopeSchema = z.union([
    z.object({ group: z.enum(SCOPE_GROUPS) }),
    z.object({
        categories: z.array(z.string().min(1).max(60)).min(1).max(MAX_SCOPE_CATEGORIES),
    }),
]);

export type Scope = z.infer<typeof ScopeSchema>;

const GROUP_LABELS: Record<(typeof SCOPE_GROUPS)[number], string> = { all: 'all categories', economy: 'economy', uniques: 'all uniques' };

/** What a scope reads as in a block's title, e.g. "all uniques" or "Currency, Fragments". */
export function toScopeLabel(categories: readonly Category[], scope: Scope): string {
    if ('group' in scope) return GROUP_LABELS[scope.group];

    return scope.categories.map((id) => toCategoryLabel(categories, id)).join(', ');
}

/** The ids of the game's categories a scope covers, in the game's own order. Ids the game does not have are left out. */
export function toScopeCategories(categories: readonly Category[], scope: Scope): string[] {
    if ('categories' in scope) return categories.filter((category) => scope.categories.includes(category.id)).map((category) => category.id);

    const group: CategoryGroup | undefined = scope.group === 'all' ? undefined : scope.group;

    return categories.filter((category) => group === undefined || category.group === group).map((category) => category.id);
}

/** The ids in a scope's list that the game has no category for; none for a group. */
export function findUnknownCategories(categories: readonly Category[], scope: Scope): string[] {
    if ('group' in scope) return [];

    const known = new Set(categories.map((category) => category.id));

    return scope.categories.filter((id) => !known.has(id));
}
