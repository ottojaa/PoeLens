import { z } from 'zod';
import { GameSchema } from '../domain/game.js';
import { PanelSchema } from './dashboard.js';

/** The longest request the "Describe a panel" box takes. */
export const MAX_DESCRIBE_PROMPT = 500;

/** What a described panel is made of: the part of a panel its content is. */
export const DescribedPanelSchema = PanelSchema.pick({ title: true, blocks: true });

/** Asks Claude to build (or change) one panel. The panel is the editor's unsaved copy, so a change starts from what is on screen. */
export const DescribeBodySchema = z.object({
    game: GameSchema,
    prompt: z.string().trim().min(1).max(MAX_DESCRIBE_PROMPT),
    panel: PanelSchema.pick({ title: true, unit: true, blocks: true }),
});

/**
 * One line of the streamed answer (newline-delimited JSON): steps while Claude works, then the panel it built or why it
 * failed. Blank lines are a heartbeat and carry nothing.
 */
export const DescribeEventSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('step'), text: z.string() }),
    z.object({ type: z.literal('done'), panel: DescribedPanelSchema, summary: z.string() }),
    z.object({ type: z.literal('failed'), message: z.string() }),
]);

/** The box is there: only the configured owner gets this answer, everyone else a 404. */
export const DescribeStatusSchema = z.object({ available: z.literal(true) });

export type DescribedPanel = z.infer<typeof DescribedPanelSchema>;
export type DescribeBody = z.infer<typeof DescribeBodySchema>;
export type DescribeEvent = z.infer<typeof DescribeEventSchema>;
