import type { ItemRef } from '@poelens/shared';
import { useState } from 'react';
import { cn } from '@/lib/utils';

const SIZES = {
    xs: 'size-7 rounded-lg text-xs',
    sm: 'size-8 rounded-lg text-[13px]',
    md: 'size-9 rounded-lg text-sm',
    lg: 'size-[60px] rounded-2xl text-2xl',
} as const;

/**
 * An item's picture, or its initial in a tile when it has none or it fails to load. The browser loads it straight from
 * the host the item names (GGG's `web.poecdn.com` or poe.ninja's `assets.poe.ninja`), with the referrer withheld, so the
 * host learns nothing about where the picture is shown.
 */
export function ItemIcon({ item, size = 'sm' }: { item: Pick<ItemRef, 'name' | 'icon'>; size?: keyof typeof SIZES }) {
    // The address that failed, not a flag: a component reused for another item must try that item's own picture.
    const [failedIcon, setFailedIcon] = useState<string | null>(null);
    const frame = cn('bg-secondary border-input text-primary grid shrink-0 place-items-center overflow-hidden border font-bold', SIZES[size]);

    if (!item.icon || item.icon === failedIcon) {
        return (
            <span aria-hidden="true" className={frame}>
                {item.name.charAt(0).toUpperCase()}
            </span>
        );
    }

    return (
        <span aria-hidden="true" className={frame}>
            <img
                src={item.icon}
                alt=""
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                onError={() => setFailedIcon(item.icon)}
                className="size-full object-contain p-0.5"
            />
        </span>
    );
}
