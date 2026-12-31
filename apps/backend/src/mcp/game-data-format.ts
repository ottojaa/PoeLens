import { GAME_LABELS, GGG_DISCLAIMER, GameSchema, type Game } from '@poelens/shared';
import type { GameDataKind } from '../collector/game-data/mismatch.js';
import { getGameDataVersion, type GameDataVersion } from '../services/game-data/index.js';
import type { ToolContext } from './context.js';
import { ToolError } from './errors.js';
import { formatAge } from './format.js';

/** The game input every game-data tool takes. Only PoE2 has game data so far. */
export const gameInput = GameSchema.default('poe2').describe('Which game. Defaults to poe2 (Path of Exile 2), the only one with game data so far.');

export const READ_ONLY = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false } as const;

/** The current snapshot, or a refusal the model can pass on: no data means no answer, never a guess. */
export async function requireGameData(ctx: ToolContext, game: Game): Promise<GameDataVersion> {
    const version = await getGameDataVersion(ctx.db, game);

    if (!version) {
        throw new ToolError(`No ${GAME_LABELS[game]} game data is loaded on this PoeLens server yet, so this cannot be answered from game data.`);
    }

    return version;
}

const KIND_LABELS: Record<GameDataKind, string> = {
    gems: 'gems',
    levelRequirements: 'gem level requirements',
    uncutGems: 'uncut gems',
    questRewards: 'quest rewards',
    areas: 'campaign areas',
    ascendancyNodes: 'ascendancy passives',
    baseItems: 'item names',
};

/** "a", "a and b", "a, b and c". */
function joinAnd(items: string[]): string {
    return items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '');
}

/**
 * The warning an answer carries when the data it reads came through a table dat-schema measures wrongly for this patch:
 * the values may be shifted, and the answer must not state them plainly. Null when nothing it reads is affected.
 */
export function misreadCaveat(version: GameDataVersion, reads: readonly GameDataKind[]): string | null {
    const mismatches = version.rowLengthMismatches.filter((mismatch) => mismatch.affects.some((kind) => reads.includes(kind)));

    if (!mismatches.length) return null;

    const kinds = reads.filter((kind) => mismatches.some((mismatch) => mismatch.affects.includes(kind))).map((kind) => KIND_LABELS[kind]);
    const tables = mismatches.map((mismatch) => `${mismatch.table} (rows are ${mismatch.fileBytes} bytes, the layout says ${mismatch.schemaBytes})`);

    return (
        `Caution: the table layouts this server reads the game files with (dat-schema) have not caught up with patch ${version.patchVersion} ` +
        `for ${joinAnd(tables)}, so the ${joinAnd(kinds)} in this answer may be misread. Treat them as unconfirmed; ` +
        `the server reloads within a day of the layouts being fixed.`
    );
}

/**
 * The start of every game-data answer: which patch the facts come from, then, on a second line, the caveat when the
 * data the answer `reads` may be misread.
 */
export function gameDataHeader(version: GameDataVersion, now: Date, reads: readonly GameDataKind[]): string {
    const header = `${GAME_LABELS[version.game]} game data, patch ${version.patchVersion} (passive tree ${version.treeVersion}), loaded ${formatAge(version.loadedAt, now)}`;
    const caveat = misreadCaveat(version, reads);

    return caveat ? `${header}\n${caveat}` : header;
}

/** Closes a game-data answer with where the data comes from. */
export function withGameDataCredit(version: GameDataVersion, lines: string[]): string {
    return [
        ...lines,
        '',
        `Read from ${GAME_LABELS[version.game]}'s game files (patch ${version.patchVersion}) and GGG's passive tree export. ${GGG_DISCLAIMER}`,
    ].join('\n');
}

/** "Dex 50%, Int 50%", leaving out attributes the gem does not need. */
export function formatAttributes(gem: { str_pct: number; dex_pct: number; int_pct: number }): string {
    const parts = [
        ['Str', gem.str_pct],
        ['Dex', gem.dex_pct],
        ['Int', gem.int_pct],
    ].filter(([, value]) => Number(value) > 0);

    return parts.map(([name, value]) => `${name} ${value}%`).join(', ') || 'none';
}
