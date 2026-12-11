import { type Kysely, sql } from 'kysely';

/**
 * Game data read from the game's own tables (GGG's patch CDN) and GGG's passive-tree export: one snapshot per patch,
 * of which one per game is current. Every other table hangs off a snapshot and goes with it, so replacing a snapshot
 * is one delete. The tables are small (about a thousand gems a patch) and only ever read within one snapshot, so the
 * primary keys are the only indexes.
 */
export async function up(db: Kysely<unknown>): Promise<void> {
    await sql`
        CREATE TABLE IF NOT EXISTS game_data_snapshots (
            id serial PRIMARY KEY,
            game text NOT NULL,
            patch_version text NOT NULL,
            schema_created_at timestamptz NOT NULL,
            tree_version text NOT NULL,
            loaded_at timestamptz NOT NULL DEFAULT now(),
            is_current boolean NOT NULL DEFAULT false,
            counts jsonb NOT NULL,
            UNIQUE (game, patch_version)
        )
    `.execute(db);
    await sql`CREATE UNIQUE INDEX IF NOT EXISTS game_data_snapshots_current_idx ON game_data_snapshots (game) WHERE is_current`.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_gems (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            metadata_id text NOT NULL,
            name text NOT NULL,
            kind text NOT NULL,
            tier integer NOT NULL,
            progression text NOT NULL,
            tags text[] NOT NULL,
            weapon_requirement text,
            weapon_classes text[] NOT NULL,
            str_pct integer NOT NULL,
            dex_pct integer NOT NULL,
            int_pct integer NOT NULL,
            description text,
            support_text text,
            PRIMARY KEY (snapshot_id, metadata_id)
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_gem_level_requirements (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            progression text NOT NULL,
            gem_level integer NOT NULL,
            required_level integer NOT NULL,
            PRIMARY KEY (snapshot_id, progression, gem_level)
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_quest_rewards (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            position integer NOT NULL,
            act integer NOT NULL,
            quest text NOT NULL,
            offer text NOT NULL,
            reward_flag text,
            reward_kind text NOT NULL,
            reward_name text NOT NULL,
            item_level integer,
            gem_level integer,
            gem_level_inferred boolean NOT NULL,
            class_restriction text[] NOT NULL,
            PRIMARY KEY (snapshot_id, position)
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_uncut_gems (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            kind text NOT NULL,
            gem_level integer NOT NULL,
            name text NOT NULL,
            drop_level integer NOT NULL,
            PRIMARY KEY (snapshot_id, kind, gem_level)
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_areas (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            area_id text NOT NULL,
            name text NOT NULL,
            act integer NOT NULL,
            area_level integer NOT NULL,
            is_town boolean NOT NULL,
            has_waypoint boolean NOT NULL,
            PRIMARY KEY (snapshot_id, area_id)
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_passive_trees (
            snapshot_id integer PRIMARY KEY REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            data jsonb NOT NULL
        )
    `.execute(db);

    await sql`
        CREATE TABLE IF NOT EXISTS game_ascendancy_nodes (
            snapshot_id integer NOT NULL REFERENCES game_data_snapshots (id) ON DELETE CASCADE,
            node_id text NOT NULL,
            class text NOT NULL,
            ascendancy text NOT NULL,
            name text NOT NULL,
            stats text[] NOT NULL,
            is_notable boolean NOT NULL,
            is_start boolean NOT NULL,
            PRIMARY KEY (snapshot_id, node_id)
        )
    `.execute(db);
}

export async function down(db: Kysely<unknown>): Promise<void> {
    for (const table of [
        'game_ascendancy_nodes',
        'game_passive_trees',
        'game_areas',
        'game_uncut_gems',
        'game_quest_rewards',
        'game_gem_level_requirements',
        'game_gems',
        'game_data_snapshots',
    ]) {
        await sql`DROP TABLE IF EXISTS ${sql.id(table)}`.execute(db);
    }
}
