#!/usr/bin/env node
// A stand-in for the Claude Code CLI, for tests and local runs of "Describe a panel": `CLAUDE_BIN` points here. It
// never calls Claude. It checks that it was started the way the server promises (no built-in tools, only the PoeLens
// MCP server, none of the server's secrets, empty folders), then plays a scripted session against the MCP endpoint it
// was given, picked by a word in the request, and prints a JSON result as `claude -p --output-format json` does.
//
//   links    an empty panel: names it and adds two links
//   ratios   two Price blocks, Chaos Orb and Orb of Annulment, each priced in Exalted Orb
//   cards    an existing panel: shows its first Price block as cards
//   assassin a build panel: reads the guide and the game data for Dusk Cleaver, then adds a heading, a gem note and a
//            Price block (fails the run if any game-data or guide call errors)
//   tools    lists the run's tools and changes nothing, so the answer is the list
//   unknown  tries an item that does not exist, and gives up
//   crash    fails as an API error would
//   hang     reads the panel, then waits until it is killed (Stop, or the timeout)
//   anything else: answers that it changed nothing

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { readdirSync } from 'node:fs';

/** A pause before each tool call, so a browser shows the steps one by one. */
const STEP_DELAY_MS = 400;
const args = process.argv.slice(2);

function option(name) {
    const index = args.indexOf(name);

    return index >= 0 ? args[index + 1] : undefined;
}

function finish(result, isError = false, code = 0) {
    process.stdout.write(JSON.stringify({ type: 'result', subtype: isError ? 'error' : 'success', is_error: isError, result }));
    process.exit(code);
}

function assertStartedSafely() {
    const problems = [];

    if (args[0] !== '-p') problems.push('-p is not first');
    if (option('--tools') !== '') problems.push('built-in tools are not off');
    if (!args.includes('--strict-mcp-config')) problems.push('--strict-mcp-config is missing');
    if (option('--allowedTools') !== 'mcp__poelens__*') problems.push('--allowedTools is not the PoeLens server alone');
    if (option('--permission-mode') !== 'dontAsk') problems.push('--permission-mode is not dontAsk');
    if (!process.env.CLAUDE_CODE_OAUTH_TOKEN) problems.push('no CLAUDE_CODE_OAUTH_TOKEN');

    for (const secret of ['DATABASE_URL', 'JWT_SECRET', 'ANTHROPIC_API_KEY', 'DESCRIBE_OWNER_EMAIL']) {
        if (process.env[secret] !== undefined) problems.push(secret + ' reached the process');
    }

    if (readdirSync(process.cwd()).length) problems.push('the working folder is not empty');
    if (!process.env.HOME || readdirSync(process.env.HOME).length) problems.push('HOME is not an empty folder');

    if (problems.length) finish('Started unsafely: ' + problems.join('; '), true, 3);
}

async function connect() {
    const server = JSON.parse(option('--mcp-config')).mcpServers.poelens;
    const client = new Client({ name: 'fake-claude', version: '1.0.0' });

    await client.connect(new StreamableHTTPClientTransport(new URL(server.url), { requestInit: { headers: server.headers } }));

    return client;
}

async function call(client, name, toolArgs = {}) {
    await new Promise((resolve) => setTimeout(resolve, STEP_DELAY_MS));

    const answer = await client.callTool({ name, arguments: toolArgs });

    return { text: answer.content.map((part) => part.text).join('\n'), isError: answer.isError === true };
}

const SCRIPTS = {
    async links(client) {
        await call(client, 'set_title', { title: 'Links' });
        await call(client, 'add_blocks', {
            blocks: [{ type: 'text', markdown: '- [poe2db](https://poe2db.tw/us/)\n- [Craft of Exile](https://www.craftofexile.com/?game=poe2)' }],
        });

        return 'Added links to poe2db and Craft of Exile.';
    },
    async ratios(client) {
        // As a model would: search, and take the Currency item's id (a name can be in several categories).
        const find = async (name) => {
            const found = await call(client, 'search_items', { query: name, limit: 20 });

            return new RegExp(`^${name} \\(Currency, id (\\d+)\\)`, 'm').exec(found.text)?.[1] ?? name;
        };
        const chaos = await find('Chaos Orb');
        const annul = await find('Orb of Annulment');
        const exalted = await find('Exalted Orb');

        await call(client, 'set_title', { title: 'Ratios' });
        await call(client, 'add_blocks', {
            blocks: [
                { type: 'price', items: [chaos], quote: exalted },
                { type: 'price', items: [annul], quote: exalted },
            ],
        });

        return 'Added the Chaos/Exalted and Annul/Exalted ratios.';
    },
    async cards(client) {
        const draft = await call(client, 'get_draft');
        const id = /\[block ([^\]]+)\] Price/.exec(draft.text)?.[1];

        if (!id) return 'There is no Price block to change.';

        await call(client, 'update_block', { block: id, changes: { display: 'card' } });

        return 'Showing the prices as cards.';
    },
    async assassin(client) {
        const reads = [
            await call(client, 'get_player_guide', { topic: 'levelling' }),
            await call(client, 'search_game_data', { query: 'dusk cleaver' }),
            await call(client, 'get_gem', { name: 'Dusk Cleaver' }),
            await call(client, 'get_gem_acquisition', { name: 'Dusk Cleaver' }),
            await call(client, 'get_ascendancy', { name: 'Nightblade' }),
        ];
        const failed = reads.find((read) => read.isError);

        if (failed) finish('A game-data read failed: ' + failed.text, true, 1);

        const gem = /^Dusk Cleaver: skill gem, tier \d+$/m.exec(reads[2].text)?.[0];
        const level = /Earliest use: character level (\d+)/.exec(reads[3].text)?.[1];
        const found = await call(client, 'search_items', { query: 'Chaos Orb', limit: 20 });
        const chaos = /^Chaos Orb \(Currency, id (\d+)\)/m.exec(found.text)?.[1] ?? 'Chaos Orb';

        await call(client, 'set_title', { title: 'Dusk Cleaver' });
        await call(client, 'add_blocks', {
            blocks: [
                { type: 'heading', text: 'Gems' },
                { type: 'text', markdown: `${gem}, from character level ${level}` },
                { type: 'price', items: [chaos] },
            ],
        });

        return 'Added the Dusk Cleaver gem and what it costs.';
    },
    async tools(client) {
        const { tools } = await client.listTools();

        return tools
            .map((tool) => tool.name)
            .sort()
            .join(', ');
    },
    async unknown(client) {
        const answer = await call(client, 'add_blocks', { blocks: [{ type: 'price', items: ['Zzyzx Orb'] }] });

        return answer.isError || answer.text.includes('No item matches') ? 'I could not find an item called Zzyzx Orb.' : 'Unexpectedly added it.';
    },
    async crash() {
        process.stderr.write('API Error: 500 {"type":"error"}\n');
        finish('API Error: 500 Internal server error', true, 1);
    },
    async hang(client) {
        await call(client, 'get_draft');
        setInterval(() => undefined, 60_000);

        return new Promise(() => undefined);
    },
};

assertStartedSafely();

// Only the user's request (between the triple quotes) picks the script, not the panel's title around it.
const request = /"""\n([\s\S]*?)\n"""/.exec(args[1] ?? '')?.[1] ?? '';
const name = Object.keys(SCRIPTS).find((word) => request.toLowerCase().includes(word));

if (!name) finish('That is not something a dashboard panel can show, so I changed nothing.');

const client = await connect();
const result = await SCRIPTS[name](client);

await client.close();
finish(result);
