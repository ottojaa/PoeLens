/** A name cut around the first place a search appears in it, case ignored, so the matched text can be marked. */
export interface MatchParts {
    before: string;
    match: string;
    after: string;
}

/** Where `query` (trimmed) first appears in `name`, or null when it does not (a fuzzy match, or nothing typed). */
export function toMatchParts(name: string, query: string): MatchParts | null {
    const needle = query.trim().toLowerCase();

    if (needle === '') return null;

    const at = name.toLowerCase().indexOf(needle);

    if (at < 0) return null;

    return { before: name.slice(0, at), match: name.slice(at, at + needle.length), after: name.slice(at + needle.length) };
}
