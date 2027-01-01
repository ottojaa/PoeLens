import type { Category } from '@poelens/shared';
import type { Fetcher } from '../http.js';
import { hasNoLines } from '../sources/poe-ninja/parse.js';
import type { CollectorStore, RunSummary } from '../store.js';
import { ParseError, type LeagueRecord, type SourceAdapter } from '../types.js';
import { isCategoryId, parseTradeGroups, toDiscoveredLabel, TRADE_STATIC_URL, type TradeGroup } from './trade-groups.js';

/** The name discovery's own runs are recorded under in `collector_runs`, which is also what limits how often it runs. */
export const DISCOVERY_SOURCE = 'category-discovery';

export const DISCOVERY_INTERVAL_MS = 24 * 60 * 60 * 1_000;

/** Until the first item pictures are saved, every currency shows a letter: that is not left to the next day. */
const FIRST_PICTURES_INTERVAL_MS = 60 * 60 * 1_000;

/** Far more candidates than GGG's list has ever held: a changed list must not turn into a flood of requests. */
const MAX_CANDIDATES = 20;

/**
 * The longest a run may take. It runs inside the price cycle, so slow answers must not eat into the time before the next
 * one: a normal run takes seconds, and candidates left over wait for the next day.
 */
const MAX_DURATION_MS = 3 * 60_000;

export interface DiscoveryLog {
    info(message: string): void;
    warn(message: string): void;
}

export interface DiscoveryDeps {
    adapter: SourceAdapter;
    store: CollectorStore;
    fetcher: Fetcher;
    log: DiscoveryLog;
    now?: () => Date;
    signal?: AbortSignal;
    maxDurationMs?: number;
}

function toMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

async function fetchBody(deps: DiscoveryDeps, url: string, counts: RunSummary): Promise<string> {
    counts.requests += 1;

    const response = await deps.fetcher.get(url, null, deps.signal);

    if (response.status !== 200) throw new Error('Unexpected status: ' + response.status);

    return response.body.toString('utf8');
}

/** Whether the price source has the category, asked the way the collector would: true when it answers with prices. */
async function isListed(deps: DiscoveryDeps, leagues: LeagueRecord[], candidate: Category, counts: RunSummary): Promise<boolean> {
    // The current softcore league first: it trades the most, so a category that exists has prices there.
    const mainFirst = [...leagues].sort((a, b) => Number(b.current && !b.hardcore) - Number(a.current && !a.hardcore));
    const [request] = deps.adapter.plan(mainFirst, [candidate]);

    if (!request) return false;

    const body = await fetchBody(deps, request.url, counts);

    // An unknown category is a 200 with no lines, whose other fields need not be ones the parser accepts.
    if (hasNoLines(body)) return false;

    return deps.adapter.parse(request, body).entries.length > 0;
}

/** Tries each candidate and starts tracking those the price source has. One that fails is logged and tried again the next day. */
async function addListed(deps: DiscoveryDeps, leagues: LeagueRecord[], candidates: Category[], counts: RunSummary, now: Date): Promise<Category[]> {
    const added: Category[] = [];

    for (const candidate of candidates) {
        if (deps.signal?.aborted) break;

        try {
            if (!(await isListed(deps, leagues, candidate, counts))) continue;
        } catch (error) {
            if (error instanceof ParseError) counts.parseErrors += 1;
            else counts.fetchErrors += 1;

            deps.log.warn(`Category discovery could not check ${candidate.id}: ${toMessage(error)}`);

            continue;
        }

        await deps.store.addCategories(deps.adapter.game, [candidate], now);
        added.push(candidate);
        counts.stored += 1;
        deps.log.info(`New category tracked: ${candidate.id} (${candidate.label})`);
    }

    return added;
}

function toCandidates(groups: TradeGroup[], log: DiscoveryLog): Category[] {
    const valid = groups.filter((group) => isCategoryId(group.id));

    if (valid.length > MAX_CANDIDATES) log.warn(`Category discovery found ${valid.length} untracked groups and checks only the first ${MAX_CANDIDATES}`);

    return valid.slice(0, MAX_CANDIDATES).map((group) => ({ id: group.id, label: toDiscoveredLabel(group), endpoint: 'exchange', group: 'economy' }));
}

/** Says which of GGG's groups hold items no category has: the price source may list them under a name of its own. */
async function warnOfGaps(deps: DiscoveryDeps, groups: TradeGroup[]): Promise<void> {
    for (const group of groups) {
        if (!group.items.length || (await deps.store.hasAnyItem(deps.adapter.game, group.items))) continue;

        deps.log.warn(`No tracked category has any item of GGG's trade group ${JSON.stringify(group.id)} (${group.items.length} items)`);
    }
}

async function runDiscovery(deps: DiscoveryDeps, leagues: LeagueRecord[], counts: RunSummary, now: Date): Promise<Category[]> {
    const groups = parseTradeGroups(await fetchBody(deps, TRADE_STATIC_URL, counts));

    // First, so that the items of a category added below get theirs as they are collected.
    await deps.store.savePictures(
        deps.adapter.game,
        groups.flatMap((group) => group.pictures),
    );

    const tracked = new Set((await deps.store.loadCategories(deps.adapter.game)).map((category) => category.id.toLowerCase()));
    const untracked = groups.filter((group) => !tracked.has(group.id.toLowerCase()));
    const added = await addListed(deps, leagues, toCandidates(untracked, deps.log), counts, now);

    await warnOfGaps(
        deps,
        untracked.filter((group) => !added.some((category) => category.id === group.id)),
    );

    return added;
}

/**
 * Reads GGG's trade data, at most once a day (once an hour until it has given the first pictures), for two things: the
 * items' pictures, and categories poe.ninja has started to list. Every group that is not tracked is asked for at
 * poe.ninja's exchange endpoint, and tracked when it has prices. Returns the new ones, for the caller to collect at once.
 * Never throws: a failure is logged and recorded on the run, what is stored stays, and the next run tries again.
 *
 * It cannot find a new stash category (uniques), nor an exchange category poe.ninja names differently from GGG. Those
 * need an entry in `BUILT_IN_CATEGORIES`; the second kind shows as the "No tracked category has any item" warning.
 */
export async function discoverCategories(options: DiscoveryDeps, leagues: LeagueRecord[]): Promise<Category[]> {
    const { adapter, store, log } = options;
    const timeout = AbortSignal.timeout(options.maxDurationMs ?? MAX_DURATION_MS);
    const deps = { ...options, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout };
    const now = (deps.now ?? (() => new Date()))();
    const counts: RunSummary = { status: 'success', error: null, requests: 0, unchanged: 0, stored: 0, priceRows: 0, parseErrors: 0, fetchErrors: 0 };
    let added: Category[] = [];

    try {
        const lastRun = await store.findLastRunStart(DISCOVERY_SOURCE, adapter.game);

        const interval = (await store.hasPictures(adapter.game)) ? DISCOVERY_INTERVAL_MS : FIRST_PICTURES_INTERVAL_MS;

        if (lastRun && now.getTime() - lastRun.getTime() < interval) return [];

        // Recorded before the first request, so that a restart or a crash halfway does not start the day's run again.
        const runId = await store.startRun(DISCOVERY_SOURCE, adapter.game, now);

        try {
            added = await runDiscovery(deps, leagues, counts, now);
            counts.status = counts.fetchErrors || counts.parseErrors ? 'partial' : 'success';
        } catch (error) {
            counts.status = 'failed';
            counts.error = toMessage(error).slice(0, 200);
            log.warn('Category discovery failed: ' + counts.error);
        }

        await store.finishRun(runId, (deps.now ?? (() => new Date()))(), counts);
    } catch (error) {
        log.warn('Category discovery could not be recorded: ' + toMessage(error));
    }

    return added;
}
