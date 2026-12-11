import { DEFAULT_UNIT, type Game, type Panel, type Unit, type UnitChoice } from '@poelens/shared';

/** The currency item each unit is counted in. */
export const UNIT_ITEM_NAME: Record<Unit, string> = { divine: 'Divine Orb', exalted: 'Exalted Orb', chaos: 'Chaos Orb' };

/** The unit a panel's prices read in: its own, else the page's. */
export function toPanelUnit(panel: Pick<Panel, 'unit'>, headerUnit: UnitChoice): UnitChoice {
    return panel.unit ?? headerUnit;
}

/** The one unit a panel ranks and filters in: its unit, or under Auto the game's default (as the server ranks). */
export function toFixedUnit(game: Game, unit: UnitChoice): Unit {
    return unit === 'auto' ? DEFAULT_UNIT[game] : unit;
}

/** What a panel's prices read in, as a name: "Exalted Orb", or the per-item unit under Auto. */
export function toUnitName(unit: UnitChoice): string {
    return unit === 'auto' ? 'the unit that suits each item' : UNIT_ITEM_NAME[unit];
}
