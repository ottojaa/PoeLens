import { CategoriesQuerySchema, CategoriesResponseSchema, type CategoriesResponse } from '@poelens/shared';
import type { FastifyInstance } from 'fastify';
import type { z } from 'zod';
import { db } from '../../../db/kysely.js';
import { loadCategories } from '../../../services/categories/index.js';

export default async function (fastify: FastifyInstance) {
    fastify.get<{ Querystring: z.infer<typeof CategoriesQuerySchema>; Reply: CategoriesResponse }>(
        '/categories',
        {
            schema: {
                tags: ['prices'],
                description: 'The price categories tracked for a game, in display order: the built-in ones, then those discovered since',
                querystring: CategoriesQuerySchema,
                response: { 200: CategoriesResponseSchema },
            },
        },
        async (request) => ({ game: request.query.game, categories: await loadCategories(db, request.query.game) }),
    );
}
