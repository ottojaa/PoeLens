import { z } from 'zod';

// Matches docker-compose.yml. Only used outside production, so a checkout with no .env still boots (and /health says "degraded").
const DEV_DATABASE_URL = 'postgres://poelens:poelens@localhost:5433/poelens';

// Only used outside production, like the database URL: tokens signed with it are worthless anywhere else.
const DEV_JWT_SECRET = 'dev-only-jwt-secret-not-for-production-use-0123456789';

const MIN_JWT_SECRET_LENGTH = 32;

const DEFAULT_COLLECTOR_CONTACT = 'https://github.com/ottojaa/PoeLens';

/** An env file's `NAME=` (empty) means unset, not an empty value. */
const optional = <T extends z.ZodTypeAny>(schema: T) => z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

const envSchema = z
    .object({
        // Server
        PORT: z.coerce.number().default(3100),
        HOST: z.string().default('0.0.0.0'),
        NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),

        // Database (Postgres + TimescaleDB). Required in production: a missing value must fail the boot, not point at localhost.
        DATABASE_URL: z.string().url().optional(),

        // Signs the access tokens. Required in production (a missing or short value fails the boot), defaulted elsewhere.
        JWT_SECRET: z
            .string()
            .min(MIN_JWT_SECRET_LENGTH, 'Must be at least ' + MIN_JWT_SECRET_LENGTH + ' characters')
            .optional(),

        // CORS (HTTP API): comma-separated origins
        CORS_ORIGIN: z.string().default('http://localhost:4300'),

        // Price collector. Off unless switched on (production only), so boots, `nx serve` and tests never poll poe.ninja.
        COLLECTOR_ENABLED: z
            .enum(['true', 'false'])
            .default('false')
            .transform((value) => value === 'true'),
        // Goes into the User-Agent so a data source can reach whoever is polling.
        COLLECTOR_CONTACT: z.string().min(1).default(DEFAULT_COLLECTOR_CONTACT),
        // Comma-separated league names; empty means the current challenge league and its hardcore version.
        COLLECTOR_LEAGUES: z
            .string()
            .default('')
            .transform((value) =>
                value
                    .split(',')
                    .map((name) => name.trim())
                    .filter(Boolean),
            ),

        // "Describe a panel": Claude Code runs on the server with the owner's own token (from `claude setup-token`) and
        // only for the owner's account. The box and its routes exist only when both are set.
        CLAUDE_CODE_OAUTH_TOKEN: optional(z.string().trim().min(1)),
        DESCRIBE_OWNER_EMAIL: optional(z.string().trim().toLowerCase().email()),
        // The Claude Code executable: on PATH in the production image; tests point it at a stub.
        CLAUDE_BIN: z.string().min(1).default('claude'),

        // Game data: a daily check for a new PoE2 patch, which then reads the game's tables from GGG's patch CDN. Off
        // unless switched on (production only), so boots, `nx serve` and tests never download the game's files.
        GAME_DATA_ENABLED: z
            .enum(['true', 'false'])
            .default('false')
            .transform((value) => value === 'true'),
    })
    .superRefine((value, ctx) => {
        if (value.NODE_ENV === 'production' && !value.DATABASE_URL) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['DATABASE_URL'], message: 'Required in production' });
        }

        if (value.NODE_ENV === 'production' && !value.JWT_SECRET) {
            ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['JWT_SECRET'], message: 'Required in production' });
        }
    })
    .transform((value) => ({ ...value, DATABASE_URL: value.DATABASE_URL ?? DEV_DATABASE_URL, JWT_SECRET: value.JWT_SECRET ?? DEV_JWT_SECRET }));

export type Env = z.infer<typeof envSchema>;

/** What "Describe a panel" needs to run, or null when it is switched off (either value unset). */
export interface DescribeConfig {
    token: string;
    ownerEmail: string;
    bin: string;
}

export function toDescribeConfig(env: Pick<Env, 'CLAUDE_CODE_OAUTH_TOKEN' | 'DESCRIBE_OWNER_EMAIL' | 'CLAUDE_BIN'>): DescribeConfig | null {
    if (!env.CLAUDE_CODE_OAUTH_TOKEN || !env.DESCRIBE_OWNER_EMAIL) return null;

    return { token: env.CLAUDE_CODE_OAUTH_TOKEN, ownerEmail: env.DESCRIBE_OWNER_EMAIL, bin: env.CLAUDE_BIN };
}

/** Validates an environment (process.env in the app). Throws a ZodError listing every problem. */
export function parseEnv(source: Record<string, string | undefined>): Env {
    return envSchema.parse(source);
}
