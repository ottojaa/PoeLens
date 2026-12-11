import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { textResult } from '../errors.js';
import { READ_ONLY } from '../game-data-format.js';
import { GUIDE_TOPIC_IDS, GUIDE_TOPICS, toGuideDocument } from '../guide/topics.js';

const MIME_TYPE = 'text/markdown';

/** The resource URI of one guide topic. */
export function toGuideUri(id: string): string {
    return `poelens://guide/${id}`;
}

function topicList(): string {
    return ['Player guide topics (call get_player_guide with one):', ...GUIDE_TOPICS.map((topic) => `- ${topic.id}: ${topic.summary}`)].join('\n');
}

/**
 * The player guide, two ways from one source: a tool, because many clients never read resources on their own, and one
 * resource per topic for clients that do. Either way a read is one topic, never the whole guide.
 */
export function registerPlayerGuide(server: McpServer) {
    server.registerTool(
        'get_player_guide',
        {
            title: 'Player guide',
            description:
                'How an experienced PoE2 player reasons about one topic: answer shape, item picks for a build, damage conversion, support gems, crafting and corrupting, prices and trade, defences, levelling. Returns one topic; with no topic, the list of topics.',
            inputSchema: { topic: z.enum(GUIDE_TOPIC_IDS).optional().describe('The topic to read; leave out for the list of topics.') },
            annotations: READ_ONLY,
        },
        (args) => {
            const topic = GUIDE_TOPICS.find((entry) => entry.id === args.topic);

            return textResult(topic ? toGuideDocument(topic) : topicList());
        },
    );

    for (const topic of GUIDE_TOPICS) {
        const uri = toGuideUri(topic.id);

        server.registerResource(`guide-${topic.id}`, uri, { title: `Player guide: ${topic.title}`, description: topic.summary, mimeType: MIME_TYPE }, () => ({
            contents: [{ uri, mimeType: MIME_TYPE, text: toGuideDocument(topic) }],
        }));
    }
}
