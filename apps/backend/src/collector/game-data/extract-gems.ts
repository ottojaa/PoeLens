import type { GemKind } from '../../db/schema.js';
import type { Tables } from './tables.js';
import type { Gem, LevelRequirement } from './types.js';

/**
 * Turns the game's text markup into plain text: "[Trigger|Triggering]" reads "Triggering", "[Hit]" reads "Hit", and a
 * styled span such as "<underline>{Bloodstalker}" reads "Bloodstalker".
 */
export function toPlainText(text: string): string {
    return text
        .replace(/<[^>]*>\{([^}]*)\}/g, '$1')
        .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2')
        .replace(/\[([^\]]*)\]/g, '$1');
}

/** Gems the game keeps for testing or for later: "[DNT-UNUSED] ...", "Coming Soon", playtest gems. */
function isPlaceholder(name: string, metadataId: string): boolean {
    return !name || name.startsWith('[DNT') || name === 'Coming Soon' || metadataId.includes('Playtest');
}

/** Support gems are their own type; spirit gems are the persistent ones (they reserve spirit). Everything else is a skill. */
function toKind(gemType: number, tagIds: string[]): GemKind {
    if (gemType === 1) return 'support';

    return tagIds.includes('persistent') ? 'spirit' : 'skill';
}

/** The row a foreign key points at, if any. */
export function at<T>(rows: T[], index: number | null | undefined): T | undefined {
    return index === null || index === undefined ? undefined : rows[index];
}

function toTags(tables: Tables, effectKeys: (number | null)[]) {
    const tags = effectKeys.flatMap((effect) => at(tables.GemEffects, effect)?.GemTags ?? []).map((tag) => at(tables.GemTags, tag));
    const ids = tags.flatMap((tag) => (tag ? [tag.Id] : []));
    // Tags with no display name (the attribute tags, "grants_active_skill") are bookkeeping, not something a player reads.
    const names = tags.flatMap((tag) => (tag && tag.Name ? [toPlainText(tag.Name)] : []));

    return { ids, names: [...new Set(names)] };
}

function toWeapon(tables: Tables, requirementKey: number | null): Pick<Gem, 'weaponRequirement' | 'weaponClasses'> {
    const requirement = at(tables.ActiveSkillWeaponRequirement, requirementKey);

    if (!requirement) return { weaponRequirement: null, weaponClasses: [] };

    const classes = requirement.WieldableClasses.flatMap((wieldable) => {
        const name = at(tables.ItemClasses, at(tables.WieldableClasses, wieldable)?.ItemClass)?.Name;

        return name ? [name] : [];
    });
    const text = at(tables.ClientStrings, requirement.String)?.Text;

    return { weaponRequirement: text ? toPlainText(text) : classes.join(', ') || null, weaponClasses: classes };
}

function toGem(tables: Tables, row: Tables['SkillGems'][number]): Gem | null {
    const base = at(tables.BaseItemTypes, row.BaseItemType);

    if (!base || isPlaceholder(base.Name, base.Id)) return null;

    const effect = at(tables.GemEffects, row.GemEffects[0]);
    const skill = at(tables.ActiveSkills, at(tables.GrantedEffects, effect?.GrantedEffect)?.ActiveSkill);
    const tags = toTags(tables, row.GemEffects);

    return {
        metadataId: base.Id,
        name: base.Name,
        kind: toKind(row.GemType, tags.ids),
        tier: row.CraftingLevel,
        progression: at(tables.ItemExperienceTypes, row.ItemExperienceType)?.Id ?? '',
        tags: tags.names,
        ...toWeapon(tables, skill?.WeaponRequirements ?? null),
        strPct: row.StrengthRequirementPercent,
        dexPct: row.DexterityRequirementPercent,
        intPct: row.IntelligenceRequirementPercent,
        description: skill?.Description ? toPlainText(skill.Description) : null,
        supportText: effect?.SupportText ? toPlainText(effect.SupportText) : null,
    };
}

/** Every real gem, once each (by base item). */
export function extractGems(tables: Tables): Gem[] {
    const byId = new Map<string, Gem>();

    for (const row of tables.SkillGems) {
        const gem = toGem(tables, row);

        if (gem && !byId.has(gem.metadataId)) byId.set(gem.metadataId, gem);
    }

    return [...byId.values()];
}

/** The required character level per gem level, for the progressions the gems use. */
export function extractLevelRequirements(tables: Tables, gems: Gem[]): LevelRequirement[] {
    const used = new Set(gems.map((gem) => gem.progression));
    const seen = new Set<string>();

    return tables.ItemExperiencePerLevel.flatMap((row): LevelRequirement[] => {
        const progression = at(tables.ItemExperienceTypes, row.ItemExperienceType)?.Id;
        const id = progression + ':' + row.ItemCurrentLevel;

        if (!progression || !used.has(progression) || seen.has(id)) return [];

        seen.add(id);

        return [{ progression, gemLevel: row.ItemCurrentLevel, requiredLevel: row.Level }];
    });
}
