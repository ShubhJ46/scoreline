import type { Match, MatchState } from '../types';
import { isFavourite, type Favourites } from './favourites.ts';
import { searchRank } from './search.ts';

/** How many matches a section shows before "Show all". */
export const PAGE_SIZE = 5;

export type MatchSection = {
  state?: MatchState; // absent for search results, which span every state and have nothing to expand
  title: string;
  data: Match[]; // the matches to render
  total: number; // matches in the section, rendered or not
  expanded: boolean;
};

const LAYOUT: { state: MatchState; title: string; newestFirst: boolean }[] = [
  { state: 'in', title: 'Live', newestFirst: false },
  { state: 'pre', title: 'Upcoming', newestFirst: false },
  { state: 'post', title: 'Results', newestFirst: true },
];

/**
 * Most important first (the server's priority), then by start time, then by id. The id tie-break makes the
 * order total, so matches never swap places between updates just because the source listed them differently.
 */
export function compareMatches(a: Match, b: Match, newestFirst = false): number {
  const byTime = Date.parse(a.start) - Date.parse(b.start);
  return a.priority - b.priority || (newestFirst ? -byTime : byTime) || a.id.localeCompare(b.id);
}

/** Groups matches into Live / Upcoming / Results, favourites first in each, and cuts collapsed ones to PAGE_SIZE. */
export function buildSections(
  matches: Match[],
  isExpanded: (state: MatchState) => boolean,
  favourites: Favourites = new Set(),
): MatchSection[] {
  const fav = new Map(matches.map((m) => [m.id, isFavourite(m, favourites)])); // once, not per comparison
  return LAYOUT.map(({ state, title, newestFirst }) => {
    const all = matches
      .filter((m) => m.state === state)
      .sort((a, b) => Number(fav.get(b.id)) - Number(fav.get(a.id)) || compareMatches(a, b, newestFirst));
    const expanded = isExpanded(state);
    return { state, title, total: all.length, expanded, data: expanded ? all : all.slice(0, PAGE_SIZE) };
  }).filter((s) => s.total > 0);
}

/**
 * Matches for a search as one list, best first: by searchRank, then favourites, then Live / Upcoming /
 * Results, then compareMatches. Empty when nothing matches.
 */
export function searchSection(matches: Match[], query: string, favourites: Favourites = new Set()): MatchSection[] {
  const found = matches.flatMap((m) => {
    const rank = searchRank(m, query);
    if (rank === undefined) return [];
    return [{ m, rank, fav: isFavourite(m, favourites), layout: LAYOUT.findIndex((l) => l.state === m.state) }];
  });
  found.sort(
    (a, b) =>
      a.rank - b.rank ||
      Number(b.fav) - Number(a.fav) ||
      a.layout - b.layout ||
      compareMatches(a.m, b.m, LAYOUT[a.layout].newestFirst),
  );
  const data = found.map((x) => x.m);
  const title = data.length === 1 ? '1 match' : `${data.length} matches`;
  return data.length ? [{ title, data, total: data.length, expanded: true }] : [];
}
