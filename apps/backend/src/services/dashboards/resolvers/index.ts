import type { DataBlockType } from '@poelens/shared';
import { resolveLists } from './list.js';
import { resolvePrices } from './price.js';
import type { Resolver } from './types.js';

/** One resolver per data-bearing block type; the mapped type makes a new type a compile error until it has one. */
export const RESOLVERS: { [T in DataBlockType]: Resolver<T> } = {
    price: resolvePrices,
    list: resolveLists,
};
