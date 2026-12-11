import type { Unit } from '@poelens/shared';
import { useCurrencyRows, type PriceScope } from '@/lib/api/prices';
import { UNIT_ITEM_NAME } from './panel-unit';

/** The id of the currency item a unit is counted in; undefined until the Currency rows are there. */
export function useUnitItemId(scope: PriceScope, unit: Unit): number | undefined {
    const rows = useCurrencyRows(scope).data?.rows;

    return rows?.find((row) => row.item.name === UNIT_ITEM_NAME[unit])?.item.id;
}
