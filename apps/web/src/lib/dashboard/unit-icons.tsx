import { UNITS, type PriceRow, type TableResponse, type Unit } from '@poelens/shared';
import { useQuery } from '@tanstack/react-query';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { currencyRowsOptions } from '@/lib/api/prices';
import { GAME } from '@/lib/economy/use-economy-context';
import { UNIT_ITEM_NAME } from './panel-unit';

/** The picture address of each unit's currency; a unit without one is absent. */
export type UnitIcons = Partial<Record<Unit, string>>;

const NONE: UnitIcons = {};

/** Each unit's picture, from the Currency row of the item it is counted in. */
export function toUnitIcons(rows: readonly PriceRow[]): UnitIcons {
    const entries = UNITS.map((unit) => [unit, rows.find((row) => row.item.name === UNIT_ITEM_NAME[unit])?.item.icon] as const);

    return Object.fromEntries(entries.filter(([, icon]) => icon));
}

/** The pictures ready to show: one that is still loading or failed is left out, so its unit keeps its letter. */
export function toReadyIcons(icons: UnitIcons, loaded: ReadonlySet<string>): UnitIcons {
    return Object.fromEntries(Object.entries(icons).filter(([, icon]) => loaded.has(icon)));
}

// Declared once, so a refetch that brings the same addresses hands back the same object and loads nothing again.
function selectUnitIcons(table: TableResponse): UnitIcons {
    return toUnitIcons(table.rows);
}

const UnitIconsContext = createContext<UnitIcons>(NONE);

/**
 * Finds and loads the units' pictures once for the whole app, so the many tiles that show one do no work of their own
 * and a unit changes from letter to picture everywhere at once. The pictures are the same in every league, so switching league keeps them.
 */
export function UnitIconsProvider({ children }: { children: ReactNode }) {
    const icons = useQuery({ ...currencyRowsOptions({ game: GAME, league: 'current' }), select: selectUnitIcons }).data ?? NONE;
    const [loaded, setLoaded] = useState<ReadonlySet<string>>(new Set());

    useEffect(() => {
        const images = Object.values(icons).map((icon) => {
            const image = new Image();

            image.referrerPolicy = 'no-referrer';
            image.onload = () => setLoaded((previous) => new Set([...previous, icon]));
            image.src = icon;

            return image;
        });

        return () => images.forEach((image) => (image.onload = null));
    }, [icons]);

    const ready = useMemo(() => toReadyIcons(icons, loaded), [icons, loaded]);

    return <UnitIconsContext.Provider value={ready}>{children}</UnitIconsContext.Provider>;
}

/** A unit's picture once it has loaded, else undefined. */
export function useUnitIcon(unit: Unit): string | undefined {
    return useContext(UnitIconsContext)[unit];
}
