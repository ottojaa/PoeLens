import { GAME_LABELS, GGG_DISCLAIMER, GameSchema, type Game } from '@poelens/shared';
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

/** The first line of every game-data answer: which patch the facts come from. */
export function gameDataHeader(version: GameDataVersion, now: Date): string {
    return `${GAME_LABELS[version.game]} game data, patch ${version.patchVersion} (passive tree ${version.treeVersion}), loaded ${formatAge(version.loadedAt, now)}`;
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
