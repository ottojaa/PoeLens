import type { Unit } from '@poelens/shared';
import { useUnitIcon } from '@/lib/dashboard/unit-icons';
import { cn } from '@/lib/utils';
import { UNIT_LETTER } from './block-format';

const SIZES = { sm: 'size-4', md: 'size-[22px]' } as const;
const LETTER_SIZES = { sm: 'rounded-[5px] text-[10px]', md: 'rounded-md text-xs' } as const;

/**
 * The unit a price is quoted in, as its currency's picture, or its letter in a tile while there is no picture to show.
 * The picture has no frame: at this size it needs all the room. Both carry the unit's name for screen readers.
 */
export function UnitMark({ unit, size = 'sm' }: { unit: Unit; size?: keyof typeof SIZES }) {
    const icon = useUnitIcon(unit);

    if (icon) return <img src={icon} alt={unit} referrerPolicy="no-referrer" className={cn('inline-block shrink-0 object-contain', SIZES[size])} />;

    return (
        <span
            role="img"
            aria-label={unit}
            className={cn('bg-secondary border-input text-primary inline-grid shrink-0 place-items-center border font-bold', SIZES[size], LETTER_SIZES[size])}
        >
            {UNIT_LETTER[unit]}
        </span>
    );
}
