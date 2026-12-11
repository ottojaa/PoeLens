import { z } from 'zod';
import { toPlainText } from './extract-gems.js';
import type { AscendancyNode } from './types.js';

/**
 * GGG's passive-tree export (`grindinggear/poe2-skilltree-export`, `data.json`): the part read here. Placeholder
 * ascendancies in the export have no name; they are skipped.
 */
const TreeSchema = z.object({
    classes: z.array(
        z.object({
            name: z.string(),
            ascendancies: z.array(z.object({ id: z.string(), name: z.string().nullish() })).default([]),
        }),
    ),
    nodes: z.record(
        z.object({
            name: z.string().optional(),
            ascendancyId: z.string().optional(),
            stats: z.array(z.string()).optional(),
            isNotable: z.boolean().optional(),
            isAscendancyStart: z.boolean().optional(),
        }),
    ),
});

/**
 * A stat line as a player reads it: the export marks keywords ("[Poison|Poisons]") and granted skills
 * ("<underline>{Bloodstalker}"), and puts a node's separate effects on separate lines.
 */
export function toStatLines(stat: string): string[] {
    return toPlainText(stat)
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean);
}

/** The ascendancy nodes of the tree, or why the export could not be read. */
export function toAscendancyNodes(tree: unknown): { nodes: AscendancyNode[] } | { problems: string[] } {
    const parsed = TreeSchema.safeParse(tree);

    if (!parsed.success) {
        const issue = parsed.error.issues[0];

        return { problems: [`Passive tree does not match: ${issue?.path.join('.')} ${issue?.message}`] };
    }

    const owners = new Map<string, { className: string; ascendancy: string }>();

    for (const playerClass of parsed.data.classes) {
        for (const ascendancy of playerClass.ascendancies) {
            if (ascendancy.name) owners.set(ascendancy.id, { className: playerClass.name, ascendancy: ascendancy.name });
        }
    }

    const nodes = Object.entries(parsed.data.nodes).flatMap(([nodeId, node]): AscendancyNode[] => {
        const owner = node.ascendancyId ? owners.get(node.ascendancyId) : undefined;

        if (!owner || !node.name) return [];

        return [
            {
                nodeId,
                className: owner.className,
                ascendancy: owner.ascendancy,
                name: node.name,
                stats: (node.stats ?? []).flatMap(toStatLines),
                isNotable: node.isNotable ?? false,
                isStart: node.isAscendancyStart ?? false,
            },
        ];
    });

    return { nodes };
}
