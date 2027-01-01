import { describe, expect, it } from 'vitest';
import { FakeNinja, tradeStatic } from '../../testing/fake-ninja.js';
import { MemoryCollectorStore } from '../../testing/memory-collector-store.js';
import { runCycle } from '../runtime.js';
import { createPoeNinjaPoe2Adapter } from '../sources/poe-ninja/poe2.js';
import { discoverCategories, DISCOVERY_SOURCE } from './discover-categories.js';
import { TRADE_STATIC_URL } from './trade-groups.js';

const HOUR = 60 * 60_000;
const START = Date.UTC(2026, 11, 31, 12);

const EXCHANGE = 'https://poe.ninja/poe2/api/economy/exchange/current/overview';

/** A collector whose clock is set by hand. `restart` keeps the stored data and nothing else. */
function setup() {
    const ninja = new FakeNinja();
    const store = new MemoryCollectorStore();
    const warnings: string[] = [];
    const log = { info: () => undefined, warn: (message: string) => void warnings.push(message) };

    const cycle = (hours = 0) => {
        const adapter = createPoeNinjaPoe2Adapter();
        const now = () => new Date(START + hours * HOUR);
        const discover = (leagues: typeof store.leagues) => discoverCategories({ adapter, store, fetcher: ninja, log, now }, leagues);

        ninja.calls = [];

        return runCycle({ adapter, store, fetcher: ninja, now, discoverCategories: discover });
    };

    const discoveries = () => store.runs.filter((run) => run.source === DISCOVERY_SOURCE).map((run) => run.summary);
    const typesAsked = () => ninja.calls.map((call) => new URL(call.url).searchParams.get('type')).filter((type) => type !== null);
    const tracks = (id: string) => store.categories.some((category) => category.id === id);

    return { ninja, store, warnings, cycle, discoveries, typesAsked, tracks };
}

describe('discoverCategories', () => {
    it('tracks a group poe.ninja has prices for, and collects it in the same cycle after everything else', async () => {
        const { ninja, store, cycle, discoveries, typesAsked } = setup();

        ninja.tradeStatic = tradeStatic([{ id: 'Currency' }, { id: 'Echoes', label: 'Echoes & Omens' }]);

        const summary = await cycle();

        expect(summary.status).toBe('success');
        expect(store.categories.at(-1)).toEqual({ id: 'Echoes', label: 'Echoes & Omens', endpoint: 'exchange', group: 'economy' });
        expect(store.raws.filter((raw) => raw.category === 'Echoes').map((raw) => raw.league)).toEqual(['Forbidden Rites', 'HC Forbidden Rites']);
        // The check in the softcore league, then one request per league. The tracked group is not asked for again.
        expect(typesAsked().slice(48)).toEqual(['Echoes', 'Echoes', 'Echoes']);
        expect(new URL(ninja.calls.at(-3)!.url).searchParams.get('league')).toBe('Forbidden Rites');
        expect(ninja.calls.findIndex((call) => call.url === TRADE_STATIC_URL)).toBe(49);
        expect(discoveries()).toEqual([expect.objectContaining({ status: 'success', requests: 2, stored: 1 })]);

        await cycle(0.25);

        expect(typesAsked().filter((type) => type === 'Echoes')).toHaveLength(2);
    });

    it('leaves out a candidate that answers empty and tries it again the next day', async () => {
        const { ninja, store, cycle, typesAsked, tracks } = setup();

        ninja.tradeStatic = tradeStatic([{ id: 'Echoes' }]);
        ninja.unlisted.add('Echoes');
        await cycle();

        expect(tracks('Echoes')).toBe(false);
        expect(store.raws.some((raw) => raw.category === 'Echoes')).toBe(false);

        ninja.unlisted.clear();
        await cycle(23);

        expect(typesAsked()).not.toContain('Echoes');

        await cycle(24);

        expect(tracks('Echoes')).toBe(true);
    });

    it.each([
        ['answers 500', { status: 500 }],
        ['changes shape', { body: Buffer.from('{"groups":[]}') }],
    ])('leaves the cycle successful when GGG %s, and tries again after an hour while there are no pictures', async (_name, answer) => {
        const { ninja, cycle, discoveries, warnings } = setup();

        ninja.overrides.set(TRADE_STATIC_URL, answer);

        expect(await cycle()).toMatchObject({ status: 'success', requests: 49, fetchErrors: 0, parseErrors: 0 });
        expect(discoveries()).toEqual([expect.objectContaining({ status: 'failed' })]);
        expect(warnings).toEqual([expect.stringMatching(/^Category discovery failed: /)]);

        const asked = () => ninja.calls.some((call) => call.url === TRADE_STATIC_URL);

        await cycle(0.75);

        expect(asked()).toBe(false);

        await cycle(1);

        expect(asked()).toBe(true);
    });

    it.each([
        ['answers 500', { status: 500 }],
        ['changes shape', { body: Buffer.from('{"groups":[]}') }],
    ])('keeps the pictures it has when GGG %s, and waits for the next day', async (_name, answer) => {
        const { ninja, store, cycle } = setup();

        ninja.tradeStatic = tradeStatic([{ id: 'Currency' }]);
        await cycle();

        const saved = store.pictures;

        expect(saved).toHaveLength(1);

        ninja.overrides.set(TRADE_STATIC_URL, answer);
        await cycle(24);
        await cycle(47);

        expect(ninja.calls.some((call) => call.url === TRADE_STATIC_URL)).toBe(false);
        expect(store.pictures).toBe(saved);
    });

    it('checks the other candidates when one fails', async () => {
        const { ninja, cycle, discoveries, warnings, tracks } = setup();

        ninja.tradeStatic = tradeStatic([{ id: 'Broken' }, { id: 'Odd' }, { id: 'Echoes' }]);
        ninja.overrides.set(`${EXCHANGE}?league=Forbidden+Rites&type=Broken`, { status: 503 });
        ninja.overrides.set(`${EXCHANGE}?league=Forbidden+Rites&type=Odd`, { body: Buffer.from('{"lines":[{"price":1}]}') });

        expect((await cycle()).status).toBe('success');
        expect([tracks('Broken'), tracks('Odd'), tracks('Echoes')]).toEqual([false, false, true]);
        expect(discoveries()).toEqual([expect.objectContaining({ status: 'partial', fetchErrors: 1, parseErrors: 1, stored: 1 })]);
        expect(warnings.filter((warning) => warning.startsWith('Category discovery could not check'))).toHaveLength(2);
    });

    it('never puts an id that is not a plain name into a request', async () => {
        const { ninja, cycle, typesAsked } = setup();

        ninja.tradeStatic = tradeStatic([{ id: 'Echoes&league=Standard' }, { id: '../stash' }, { id: 'currency' }]);
        await cycle();

        expect(typesAsked()).toHaveLength(48);
    });

    it('warns of a group whose items no category has, and only of that', async () => {
        const { ninja, warnings, cycle } = setup();

        ninja.unlisted = new Set(['Vaal', 'Waystones', 'Misc']);
        ninja.tradeStatic = tradeStatic([
            { id: 'Vaal', items: ['Divine Orb', 'Something Else'] },
            { id: 'Waystones', items: ['Waystone (Tier 1)'] },
            { id: 'Misc', items: [] },
        ]);
        await cycle();

        expect(warnings).toEqual(['No tracked category has any item of GGG\'s trade group "Waystones" (1 items)']);
    });

    it('gives up on answers that never come, so that the next price cycle starts on time', async () => {
        const { ninja, store, cycle } = setup();

        await cycle();

        const answer = ninja.get.bind(ninja);

        ninja.tradeStatic = tradeStatic([{ id: 'Echoes' }, { id: 'Sigils' }]);
        ninja.calls = [];

        const warnings: string[] = [];
        const added = await discoverCategories(
            {
                adapter: createPoeNinjaPoe2Adapter(),
                store,
                fetcher: {
                    get: (url, etag, signal) =>
                        url === TRADE_STATIC_URL
                            ? answer(url, etag)
                            : new Promise((_resolve, reject) => {
                                  ninja.calls.push({ url, etag });
                                  signal?.addEventListener('abort', () => reject(new Error('Timed out')));
                              }),
                },
                log: { info: () => undefined, warn: (message) => void warnings.push(message) },
                now: () => new Date(START + 24 * HOUR),
                maxDurationMs: 50,
            },
            store.leagues,
        );

        expect(added).toEqual([]);
        expect(ninja.calls).toHaveLength(2);
        expect(warnings[0]).toBe('Category discovery could not check Echoes: Timed out');
    });

    it('does not run when the cycle was told to stop', async () => {
        const { ninja, store } = setup();
        const abort = new AbortController();
        const adapter = createPoeNinjaPoe2Adapter();
        let asked = false;

        abort.abort();

        const summary = await runCycle({
            adapter,
            store,
            fetcher: ninja,
            signal: abort.signal,
            discoverCategories: async () => {
                asked = true;

                return [];
            },
        });

        expect(summary.status).toBe('failed');
        expect(asked).toBe(false);
    });
});
