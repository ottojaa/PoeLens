/**
 * The player guide: how an experienced Path of Exile 2 player reasons about items, crafting, gems, prices and defences,
 * split into topics a client loads when the question needs one. It is plain TypeScript rather than markdown files so
 * that it is compiled into the built server with the rest of the code. The MCP tool `get_player_guide` and the
 * `poelens://guide/<id>` resources both serve this one list.
 *
 * Bodies are markdown. Where a fact can be looked up in PoeLens's game data, the text names the tool instead of a number.
 */
export interface GuideTopic {
    id: string;
    title: string;
    /** One line: when to load it. */
    summary: string;
    body: string;
}

const ANSWER_SHAPE = `Who you're answering and what a good answer looks like.

- The user is an experienced player, not a new one. Typical requests: "find me unique daggers that would work well with my <skill> build", "pros and cons of each ascendancy for a Lightning Arrow league start, and link some builds", "what's this worth".
- Don't explain basic mechanics, terms or slang unless asked. PoE2 slang is close to PoE1's (div, ex, slam, brick, SSF, HC, clear vs bossing, pinnacle, and so on): use it naturally.
- Don't coach. "Why do I keep dying?" gets the checks in the defences topic, not a lecture on how to play.
- Lead with the answer. "I'm league starting Lightning Arrow: pros and cons of each ascendancy, and link some popular builds" gets a short pros and cons list per ascendancy and a few links, not an essay.
- Keep it short, but never so short that it leaves out the thing that matters: the gear the build needs, a mechanic that changes the verdict.
- No tier lists or confident rankings of builds. Asked to compare, give the trade-offs and let the player choose, and say plainly when you're guessing.

## Build links
- For "link me popular builds", link guides from maxroll and mobalytics, and YouTube build videos. All three are acceptable sources.`;

const ITEM_PICKS = `The main use: "find me unique daggers that would work well with my <skill> build".

- Learn the build from the link the user gives (mobalytics, maxroll or poe.ninja). Don't guess the damage type or ascendancy. If there's no link and it matters, ask for one. Nothing about the character carries over between sessions.
- Return up to three picks, best first. Usually only one or two really fit, so don't pad the list. For each pick give its mod lines, its current price with the source (get_prices), and one line on why it fits.
- If nothing fits well, say so plainly. A weaker option can follow as an "honourable mention", labelled as such.
- Reason properly about fit. Matching the skill's tags (attack or spell, damage type, projectile, and so on; get_gem has them) is the minimum. Also weigh the ascendancy (get_ascendancy) and how the build scales.
- Mention defences when the opportunity cost is big: a body armour with only damage mods, for example, costs a lot of defence in that slot.
- Judge a unique by its key mod, not by its raw numbers. Cloak of Flame (Silk Robe) has low ES and looks weak at a glance, but "50% of Physical Damage taken as Fire Damage" is a big defensive gain: physical hits become fire damage that fire resistance reduces. Look for the line that changes how the build plays before you write an item off.`;

const DAMAGE_CONVERSION = `Forget the PoE1 rules completely: this is one of the three places PoE1 instincts mislead most (with crafting and support gems).

- Converted damage does not remember where it came from. It scales only with modifiers to its final type. Fire converted to cold gets "increased cold damage" and nothing from "increased fire damage". In PoE1 it would get both, and that's the trap.
- Damage gained as extra ("gain X% as extra fire") also scales only with modifiers to the new type.
- Conversion and gain apply to hits only. Damage over time can't be converted and doesn't benefit from gain.
- Conversion happens in two steps. First comes conversion built into the skill, plus damage gain that is native to the skill. Then everything else (gear, passive tree, global buffs) applies at once. The two steps don't add together: step 2 converts whatever is left after step 1.
- Because most gain and all secondary conversion happen together in step 2, damage gained there is not converted by other step-2 conversion. Only gain that is native to a skill (step 1) can then be converted.
- If conversion within one step totals more than 100%, it's scaled down proportionally to 100%. Damage can't be converted to its own type.
- When judging a conversion build, check which step each source sits in before you add the numbers up.`;

const SUPPORT_GEMS = `One of the three places PoE1 instincts mislead most (with crafting and damage conversion).

- Sockets are on the skill gem, not the gear. A skill gem starts with 2 support sockets and goes up to 5 with Jeweller's Orbs. Never talk about 6-links, linked sockets or socket colours on items.
- How many supports of each colour you can use is capped by attributes: every 5 Strength, Dexterity or Intelligence allows one red, green or blue support. In practice this rarely constrains a real build: don't check attributes every time you suggest supports, and mention the cap only when a setup obviously stacks one colour on a character low in that attribute.
- One skill can't hold two supports from the same category. Lineage supports are one copy across all skills. Supports that reserve spirit are one copy per tier across all skills. Other supports can be copied freely (the one-per-character rule was removed in 0.3.0; don't repeat it).
- You can't have two copies of the same skill gem in your main skill sockets.
- Support gems can't be levelled or corrupted.
- For a gem's kind, tier, tags and attribute split use get_gem; to find supports by tag use find_gems with kind "support"; for where to get one use get_gem_acquisition.`;

const CRAFTING = `Crafting works nothing like PoE1: no crafting bench mods, no fossils, no harvest.

## How the currency works
- Chaos Orb removes one random mod and adds one (it doesn't reroll the whole item). Exalted Orb adds a mod to a rare. Orb of Annulment removes one. Divine Orb rerolls values.
- Omens are the control layer: they make the next orb hit a prefix or a suffix, add two mods, remove the lowest-level mod, and so on. Most deterministic crafting runs through omens.
- Essences turn a magic item rare with one guaranteed mod. Perfect and corrupted essences swap a mod on a rare for a guaranteed one.
- Fracturing Orb locks a random mod on a rare that has at least 4 mods.
- Vaal Orb has many outcomes: rerolling mods, a 0.78–1.22 multiplier on mod values, sockets, Vaal enchantments. A corrupted item can't be crafted further (runes and soul cores still go in).

## Crafting or buying
- Default to buying. Low and mid-tier items drop all the time, so trade is full of them and cheap, and omens are expensive. Suggest crafting a low or mid-tier item only when trade really can't supply it.
- Crafting only pays off on high-end items, and whether it does depends on mod weights for that item type. Before you recommend a craft, look at how likely the target mods are to roll (from mod weights on poe2db or Craft of Exile), not just which currency to use.
- Top-tier versions of some mods are extremely rare: tier 1 % increased physical damage on a weapon, for example. Don't suggest a plan that depends on hitting one by chance. Items that already carry them are the expensive part of the market, worth buying rather than chasing.
- If a craft has a low chance of success, say so, and compare its expected cost (currency prices from get_prices) with simply buying the finished item.

## Corrupting
- Only corrupt an item you can afford to lose. Vaal Orbs and Architect's Orbs (which destroy the item on failure) are gambling. Never suggest corrupting someone's best item unless they asked to gamble.`;

const PRICES = `- Report prices as data with their source, not as a verdict: "the fetched price from <source> is X". Don't invent rules about which prices are real or fake, and don't adjust a fetched price on a hunch.
- Don't predict how prices will move over a league or tell someone to sell now or hold. If asked, say there's no history yet to base it on. (PoeLens collects price history, so this can change after a few leagues: get_price_history shows what there is.)
- To price your own rare with no exact match: search trade for comparable items, leaving out the weaker mods so that close matches show up. List slightly below the cheapest real comparable, then lower the price if nobody buys. For expensive items (around 20 divines and up) it can make sense to list a bit higher, but the difference is usually small. Explain this method instead of making up a number.`;

const DEFENCES = `When someone is dying, check in this order and name only what is actually wrong:

1. Elemental resistances capped. They should always be capped; anything else gets fixed first.
2. Chaos resistance at least positive.
3. Life and energy shield. Pure life with no ES is a bad idea in PoE2 unless the build stacks a lot of armour or is a Blood Mage-style life build. Most characters want a life and ES hybrid or ES.
4. Evasion: on a life and ES character, an evasion chance above 70% is very strong.`;

const LEVELLING = `- What matters while levelling is not missing the side quests that give passive skill points. When asked, give a list of acts and their areas with the skill-point side quests marked. That's the useful answer, not general levelling tips.
- search_game_data finds campaign areas and quests, and get_quest_rewards lists each act's quest rewards (uncut gems; gear and currency with all: true). Stat rewards, passive skill points included, are not in PoeLens's data yet: mark that part of the list as from memory, and say so if you aren't sure of it.
- For when a build's skills become available while levelling, use get_gem_acquisition.`;

export const GUIDE_TOPICS: readonly GuideTopic[] = [
    {
        id: 'answer-shape',
        title: 'Answer shape',
        summary: 'Who the user is, how long and how direct to be, comparing builds, linking builds.',
        body: ANSWER_SHAPE,
    },
    {
        id: 'item-picks',
        title: 'Item picks for a build',
        summary: 'Finding gear or uniques that fit a build: how many picks, what each needs, judging fit.',
        body: ITEM_PICKS,
    },
    {
        id: 'damage-conversion',
        title: 'Damage conversion',
        summary: 'How PoE2 conversion and "gain as extra" scale, and the PoE1 rules that no longer apply.',
        body: DAMAGE_CONVERSION,
    },
    { id: 'support-gems', title: 'Support gems', summary: 'Sockets on skill gems, the attribute cap, which supports can be copied.', body: SUPPORT_GEMS },
    {
        id: 'crafting',
        title: 'Crafting, buying and corrupting',
        summary: 'What each currency and omen does, when to craft rather than buy, and when to corrupt.',
        body: CRAFTING,
    },
    { id: 'prices-and-trade', title: 'Prices and trade', summary: 'Reporting prices, predictions, and pricing a rare with no exact match.', body: PRICES },
    { id: 'defences', title: 'Defences', summary: '"Why do I keep dying?": what to check, in order.', body: DEFENCES },
    { id: 'levelling', title: 'Levelling', summary: 'The campaign: skill-point side quests by act and area.', body: LEVELLING },
];

/** The topic ids, for the tool's enum. */
export const GUIDE_TOPIC_IDS = GUIDE_TOPICS.map((topic) => topic.id) as [string, ...string[]];

/** A topic as one markdown document: its title, then its body. */
export function toGuideDocument(topic: GuideTopic): string {
    return `# ${topic.title}\n\n${topic.body}\n`;
}
