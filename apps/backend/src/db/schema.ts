import type { CategoryEndpoint, CategoryGroup } from '@poelens/shared';
import type { ColumnType, Generated } from 'kysely';

/**
 * Kysely table types. Each interface matches its PostgreSQL table exactly; add one per table as migrations create them.
 * Tables are added here together with the migration that creates them.
 */

export interface LeaguesTable {
    game: string;
    name: string;
    hardcore: boolean;
    current: Generated<boolean>;
    first_seen: Date;
    last_seen: Date;
}

export interface CategoriesTable {
    game: string;
    /** poe.ninja's `type` query value; `items.category` holds the same. */
    id: string;
    label: string;
    endpoint: CategoryEndpoint;
    nav_group: CategoryGroup;
    /** Place in the built-in list; null for a discovered category, which sorts after those. */
    position: number | null;
    first_seen: Date;
}

export interface ItemsTable {
    id: Generated<number>;
    game: string;
    name: string;
    base_type: string | null;
    category: string;
    /** On GGG's image host, else null. */
    icon: string | null;
}

export interface ItemPicturesTable {
    game: string;
    /** Lower-cased item name. */
    name: string;
    url: string;
}

export interface ItemKeysTable {
    source: string;
    game: string;
    external_key: string;
    item_id: number;
}

export interface RawResponsesTable {
    id: Generated<number>;
    source: string;
    game: string;
    kind: string;
    league: Generated<string>;
    category: Generated<string>;
    url: string;
    fetched_at: Date;
    status: number;
    etag: string | null;
    sha256: string;
    /** Gzipped response body. */
    body: Buffer;
    /**
     * Null until the response has been parsed and its rows written. Always null for `exchange-history` rows (the price
     * backfill's): only rows with a version count as a category's snapshot, and past prices must never be the current ones.
     */
    parser_version: number | null;
    parse_error: string | null;
}

export interface PricesTable {
    /** When a live snapshot was fetched, or the end of the hour a backfilled price covers. */
    time: Date;
    game: string;
    league: string;
    item_id: number;
    /** `poe.ninja` for collected prices, `ggg.currency-exchange` for backfilled ones. */
    source: string;
    divine: number;
    exalted: number;
    chaos: number;
    listings: number | null;
    /** Value traded, in divine. */
    volume: number | null;
    low_confidence: Generated<boolean>;
    raw_id: number;
}

export type CollectorRunStatus = 'running' | 'success' | 'partial' | 'failed' | 'abandoned';

export interface CollectorRunsTable {
    id: Generated<number>;
    source: string;
    game: string;
    started_at: Date;
    finished_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
    status: CollectorRunStatus;
    error: string | null;
    requests: Generated<number>;
    unchanged: Generated<number>;
    stored: Generated<number>;
    price_rows: Generated<number>;
    parse_errors: Generated<number>;
    fetch_errors: Generated<number>;
}

/**
 * - `pending`: still to fetch. `failed`: the file could not be read or stored; tried again a day after `updated_at`.
 * - `filled`: at least one price stored. `no_trades`: nothing of the category traded in the league that hour.
 * - `no_rates`: the league had no divine/exalted or no divine/chaos trades, so nothing could be converted.
 * - `missing`: GGG has no file for the hour.
 */
export type PriceBackfillStatus = 'pending' | 'filled' | 'no_trades' | 'no_rates' | 'missing' | 'failed';

/** One hour of one category in one league that was not collected live: the backfill's work list and its record. */
export interface PriceBackfillHoursTable {
    game: string;
    league: string;
    category: string;
    /** The start of the hour the trades fell in. Its prices are stored at the end of it. */
    hour: Date;
    status: Generated<PriceBackfillStatus>;
    price_rows: Generated<number>;
    updated_at: Generated<Date>;
}

export type UserRole = 'admin' | 'member';

export interface UsersTable {
    id: Generated<string>;
    /** Stored lower-cased; a unique index on lower(email) keeps it that way. */
    email: string;
    display_name: string;
    password_hash: string;
    role: UserRole;
    is_active: Generated<boolean>;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
    last_login_at: Date | null;
    /** The user's saved theme, mode and unit; read through `parsePreferences`, which drops stale values. */
    preferences: Generated<unknown>;
}

export interface UserIdentitiesTable {
    provider: string;
    subject: string;
    user_id: string;
    created_at: Generated<Date>;
}

export interface RefreshTokensTable {
    id: Generated<string>;
    user_id: string;
    token_hash: string;
    expires_at: Date;
    created_at: Generated<Date>;
}

export interface InvitesTable {
    id: Generated<string>;
    token_hash: string;
    role: UserRole;
    created_by: string | null;
    created_at: Generated<Date>;
    expires_at: Date;
    used_at: Date | null;
    used_by: string | null;
    revoked_at: Date | null;
}

export interface PasswordResetsTable {
    id: Generated<string>;
    token_hash: string;
    user_id: string;
    created_by: string | null;
    created_at: Generated<Date>;
    expires_at: Date;
    used_at: Date | null;
}

export interface WatchlistItemsTable {
    user_id: string;
    item_id: number;
    created_at: Generated<Date>;
}

export interface ApiTokensTable {
    id: Generated<string>;
    user_id: string;
    name: string;
    /** sha256 of the whole secret, `pl_` included. The secret itself is never stored. */
    token_hash: string;
    /** The secret's first characters, for the list. */
    prefix: string;
    created_at: Generated<Date>;
    last_used_at: Date | null;
}

export interface DashboardsTable {
    id: Generated<string>;
    user_id: string;
    game: string;
    name: string;
    /** Tab order within the user's game, from 0. */
    position: number;
    /** The panels as JSON text: node-postgres would turn a JS array into a Postgres array literal, so writes pass a string. */
    panels: ColumnType<unknown, string, string>;
    /** Counts saves; 0 is only ever the stored starter, before its first save. */
    revision: Generated<number>;
    created_at: Generated<Date>;
    updated_at: Generated<Date>;
}

export interface GameDataSnapshotsTable {
    id: Generated<number>;
    game: string;
    /** The patch the game tables were read from, e.g. "1.0.0.2". */
    patch_version: string;
    /** When the dat-schema release used to read the tables was built: a newer schema reloads the same patch. */
    schema_created_at: Date;
    /** The tag of GGG's passive-tree export the tree came from. */
    tree_version: string;
    loaded_at: Generated<Date>;
    is_current: Generated<boolean>;
    /** Rows per table, warnings and row-length mismatches from the load, as JSON text. */
    counts: ColumnType<unknown, string, string>;
}

export type GemKind = 'skill' | 'support' | 'spirit';

export interface GameGemsTable {
    snapshot_id: number;
    /** The gem's base item id in the game files, e.g. "Metadata/Items/Gems/SkillGemBladeOfNight". */
    metadata_id: string;
    name: string;
    kind: GemKind;
    /** The gem's tier; 0 when uncut gems do not offer it. */
    tier: number;
    /** Which required-level table the gem levels with (`game_gem_level_requirements.progression`). */
    progression: string;
    tags: string[];
    weapon_requirement: string | null;
    weapon_classes: string[];
    str_pct: number;
    dex_pct: number;
    int_pct: number;
    description: string | null;
    support_text: string | null;
}

export interface GameGemLevelRequirementsTable {
    snapshot_id: number;
    progression: string;
    gem_level: number;
    required_level: number;
}

export type QuestRewardKind = 'uncut_skill' | 'uncut_support' | 'uncut_spirit' | 'item';

export interface GameQuestRewardsTable {
    snapshot_id: number;
    /** Campaign order within the snapshot: act, then the order the game lists the offers in. */
    position: number;
    act: number;
    quest: string;
    /** The reward window: a player picks one reward per offer. */
    offer: string;
    /** The flag set once a reward is taken; offers that share one give a single reward between them. */
    reward_flag: string | null;
    reward_kind: QuestRewardKind;
    reward_name: string;
    item_level: number | null;
    gem_level: number | null;
    /** True when `gem_level` was worked out from the item level rather than read from the game. */
    gem_level_inferred: boolean;
    class_restriction: string[];
}

export interface GameUncutGemsTable {
    snapshot_id: number;
    kind: Exclude<QuestRewardKind, 'item'>;
    gem_level: number;
    name: string;
    /** The base item's drop level: the lowest area level it is generated in. */
    drop_level: number;
}

export interface GameAreasTable {
    snapshot_id: number;
    area_id: string;
    name: string;
    act: number;
    area_level: number;
    is_town: boolean;
    has_waypoint: boolean;
}

export interface GameBaseItemsTable {
    snapshot_id: number;
    /** The id GGG's APIs use, e.g. "Metadata/Items/Currency/CurrencyRerollRare". */
    metadata_id: string;
    /** Not unique: a currency and a quest item can share one. */
    name: string;
}

export interface GamePassiveTreesTable {
    snapshot_id: number;
    /** GGG's `data.json` as published, as JSON text. */
    data: ColumnType<unknown, string, string>;
}

export interface GameAscendancyNodesTable {
    snapshot_id: number;
    node_id: string;
    class: string;
    ascendancy: string;
    name: string;
    stats: string[];
    is_notable: boolean;
    is_start: boolean;
}

export interface Database {
    game_data_snapshots: GameDataSnapshotsTable;
    game_gems: GameGemsTable;
    game_gem_level_requirements: GameGemLevelRequirementsTable;
    game_quest_rewards: GameQuestRewardsTable;
    game_uncut_gems: GameUncutGemsTable;
    game_areas: GameAreasTable;
    game_base_items: GameBaseItemsTable;
    game_passive_trees: GamePassiveTreesTable;
    game_ascendancy_nodes: GameAscendancyNodesTable;
    leagues: LeaguesTable;
    categories: CategoriesTable;
    items: ItemsTable;
    item_pictures: ItemPicturesTable;
    item_keys: ItemKeysTable;
    raw_responses: RawResponsesTable;
    prices: PricesTable;
    collector_runs: CollectorRunsTable;
    price_backfill_hours: PriceBackfillHoursTable;
    users: UsersTable;
    user_identities: UserIdentitiesTable;
    refresh_tokens: RefreshTokensTable;
    invites: InvitesTable;
    password_resets: PasswordResetsTable;
    watchlist_items: WatchlistItemsTable;
    api_tokens: ApiTokensTable;
    dashboards: DashboardsTable;
}
