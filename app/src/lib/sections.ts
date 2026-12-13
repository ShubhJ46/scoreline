import type { Match, MatchState } from '../types';
import { isFavourite, type Favourites } from './favourites.ts';
import { searchRank } from './search.ts';

/** How many matches a section shows before "Show all". */
export const PAGE_SIZE = 5;

export type MatchSection = {
  state: MatchState | null; // null for search results, which span every state and aren't paged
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

type SectionOptions = { favourites?: Favourites; pageSize?: number };

/** Groups matches into Live / Upcoming / Results, favourites first in each, and cuts collapsed ones to pageSize. */
export function buildSections(
  matches: Match[],
  isExpanded: (state: MatchState) => boolean,
  { favourites = new Set(), pageSize = PAGE_SIZE }: SectionOptions = {},
): MatchSection[] {
  const fav = new Map(matches.map((m) => [m.id, isFavourite(m, favourites)])); // once, not per comparison
  return LAYOUT.map(({ state, title, newestFirst }) => {
    const all = matches
      .filter((m) => m.state === state)
      .sort((a, b) => Number(fav.get(b.id)) - Number(fav.get(a.id)) || compareMatches(a, b, newestFirst));
    const expanded = isExpanded(state);
    return { state, title, total: all.length, expanded, data: expanded ? all : all.slice(0, pageSize) };
  }).filter((s) => s.total > 0);
}

/**
 * Matches for a search as one list, best first: by searchRank, then favourites, then Live / Upcoming /
 * Results, then compareMatches. Empty when nothing matches.
 */
export function searchSection(matches: Match[], query: string, favourites: Favourites = new Set()): MatchSection[] {
  const stateOrder = (m: Match) => LAYOUT.findIndex((l) => l.state === m.state);
  const found = matches.flatMap((m) => {
    const rank = searchRank(m, query);
    return rank === undefined ? [] : [{ m, key: [rank, isFavourite(m, favourites) ? 0 : 1, stateOrder(m)] }];
  });
  found.sort(
    (a, b) =>
      a.key[0] - b.key[0] ||
      a.key[1] - b.key[1] ||
      a.key[2] - b.key[2] ||
      compareMatches(a.m, b.m, a.m.state === 'post'),
  );
  const data = found.map((x) => x.m);
  const title = data.length === 1 ? '1 match' : `${data.length} matches`;
  return data.length ? [{ state: null, title, data, total: data.length, expanded: true }] : [];
}
