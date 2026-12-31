import { describe, expect, it } from 'vitest';
import { createCdnGameDataSource, SCHEMA_URL, toNewestTag, toPatchVersion, toTreeUrl, TREE_TAGS_URL, VERSION_URL } from './source.js';

describe('toPatchVersion', () => {
    it('reads the version from the patch URL ggpk.exposed answers with, or from a bare version', () => {
        expect(toPatchVersion('https://patch-poe2.poecdn.com/1.0.0.2/\n')).toBe('1.0.0.2');
        expect(toPatchVersion('4.1.2')).toBe('4.1.2');
    });

    it('takes the whole version however many parts it has, never the tail of a longer one', () => {
        expect(toPatchVersion('https://patch-poe2.poecdn.com/1.0.1.2.3/')).toBe('1.0.1.2.3');
        expect(toPatchVersion('1.0.1.2.3\n')).toBe('1.0.1.2.3');
        expect(toPatchVersion('10.20.30.40.50.60')).toBe('10.20.30.40.50.60');
    });

    it.each([
        '<html>Maintenance</html>',
        '',
        '1.0',
        'v1.0.0.2',
        '1.0.0.2-beta',
        'https://patch-poe2.poecdn.com/x1.0.0.2/',
        'https://1.0.0.2/',
        'Error 1.0.0.2',
    ])('refuses anything else: %j', (body) => {
        expect(() => toPatchVersion(body)).toThrow('Unexpected patch version answer: ' + body);
    });
});

describe('toNewestTag', () => {
    it('compares versions part by part and ignores other tags', () => {
        expect(toNewestTag([{ name: '0.9.0' }, { name: 'preview' }, { name: '0.10.0' }, { name: '0.5.5' }])).toBe('0.10.0');
    });

    it('refuses an export without version tags', () => {
        expect(() => toNewestTag([{ name: 'main' }])).toThrow('No version tags in the passive tree export');
    });
});

describe('createCdnGameDataSource', () => {
    /** A fetch that answers from a table of URLs and records what was asked, headers included. */
    function fakeFetch(answers: Record<string, () => Response>) {
        const requests: { url: string; userAgent: string | null }[] = [];
        const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
            const url = String(input);

            requests.push({ url, userAgent: new Headers(init?.headers).get('user-agent') });

            return (answers[url] ?? (() => new Response('missing', { status: 404 })))();
        }) as typeof fetch;

        return { fetchImpl, requests };
    }

    it('asks each service with the PoeLens User-Agent and parses its answer', async () => {
        const schema = { version: 7, createdAt: 1_765_400_000, tables: [{ name: 'Things', validFor: 2, columns: [] }] };
        const tree = { classes: [], nodes: {} };
        const { fetchImpl, requests } = fakeFetch({
            [VERSION_URL]: () => new Response('https://patch-poe2.poecdn.com/9.8.7.6/'),
            [SCHEMA_URL]: () => Response.json(schema),
            [TREE_TAGS_URL]: () => Response.json([{ name: '9.8.0' }, { name: '9.10.0' }]),
            [toTreeUrl('9.10.0')]: () => Response.json(tree),
        });
        const source = createCdnGameDataSource({ userAgent: 'PoeLens/test', fetchImpl });
        const version = await source.fetchTreeVersion();

        expect(await source.fetchPatchVersion()).toBe('9.8.7.6');
        expect(await source.fetchSchema()).toEqual(schema);
        expect(version).toBe('9.10.0');
        expect(await source.fetchTree(version)).toEqual(tree);
        expect(requests.every((request) => request.userAgent === 'PoeLens/test')).toBe(true);
    });

    it('fails on an error status instead of reading the error page', async () => {
        const { fetchImpl } = fakeFetch({ [VERSION_URL]: () => new Response('Access Denied', { status: 403 }) });
        const source = createCdnGameDataSource({ userAgent: 'PoeLens/test', fetchImpl });

        await expect(source.fetchPatchVersion()).rejects.toThrow('Download failed: 403 ' + VERSION_URL);
    });

    it('refuses a schema file of another shape', async () => {
        const { fetchImpl } = fakeFetch({ [SCHEMA_URL]: () => Response.json({ tables: 'none' }) });

        await expect(createCdnGameDataSource({ userAgent: 'PoeLens/test', fetchImpl }).fetchSchema()).rejects.toThrow();
    });
});
