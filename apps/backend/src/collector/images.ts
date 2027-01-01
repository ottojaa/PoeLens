/**
 * GGG's image host. Its pictures may be shown on any site; poe.ninja's own (`assets.poe.ninja`) answers 403 to a browser
 * asking from another site, so only addresses on this host are ever stored.
 */
export const IMAGE_HOST = 'https://web.poecdn.com';

/** A path on GGG's image host ("/gen/image/...") as a full address. Anything else is no picture. */
export function toPathImageUrl(path: string | null | undefined): string | null {
    if (!path?.startsWith('/') || path.startsWith('//')) return null;

    return URL.canParse(IMAGE_HOST + path) ? IMAGE_HOST + path : null;
}

/** A picture given as a path or a full address, as a full address on GGG's image host. Anything else is no picture. */
export function toImageUrl(image: string | null | undefined): string | null {
    return toPathImageUrl(image?.startsWith(IMAGE_HOST + '/') ? image.slice(IMAGE_HOST.length) : image);
}
