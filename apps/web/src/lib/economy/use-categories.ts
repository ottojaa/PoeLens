import { BUILT_IN_CATEGORIES, toCategoryLabel, type Category } from '@poelens/shared';
import { useCategoriesQuery } from '@/lib/api/prices';
import { GAME } from './use-economy-context';

/**
 * The categories the server tracks, in display order. While they load, or when the request fails, this is the list built
 * into the app, so navigation never goes blank; it then lacks the categories discovered since.
 */
export function useCategories(): readonly Category[] {
    return useCategoriesQuery(GAME).data?.categories ?? BUILT_IN_CATEGORIES[GAME];
}

/** Turns a category id into its display name. */
export function useCategoryLabel(): (categoryId: string) => string {
    const categories = useCategories();

    return (categoryId) => toCategoryLabel(categories, categoryId);
}
