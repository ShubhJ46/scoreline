import type { Match, MatchState } from '../types';
import { isFavourite, type Favourites } from './favourites.ts';

/** How many matches a section shows before "Show all". */
export const PAGE_SIZE = 5;

export type MatchSection = {
  state: MatchState;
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

type SectionOptions = {
  favourites?: Favourites;
  /** A search's rank for each match, lower first. */
  relevance?: (m: Match) => number;
  /** Matches a collapsed section shows; Infinity turns paging off. */
  pageSize?: number;
};

/**
 * Groups matches into Live / Upcoming / Results and cuts collapsed ones to pageSize. Each is sorted by
 * relevance, then favourites first, then compareMatches.
 */
export function buildSections(
  matches: Match[],
  isExpanded: (state: MatchState) => boolean,
  { favourites = new Set(), relevance = () => 0, pageSize = PAGE_SIZE }: SectionOptions = {},
): MatchSection[] {
  // Computed once per match rather than in every comparison.
  const rel = new Map(matches.map((m) => [m.id, relevance(m)]));
  const fav = new Map(matches.map((m) => [m.id, isFavourite(m, favourites)]));
  const byRelevance = (a: Match, b: Match) => rel.get(a.id)! - rel.get(b.id)!;
  const favFirst = (a: Match, b: Match) => Number(fav.get(b.id)) - Number(fav.get(a.id));
  return LAYOUT.map(({ state, title, newestFirst }) => {
    const all = matches
      .filter((m) => m.state === state)
      .sort((a, b) => byRelevance(a, b) || favFirst(a, b) || compareMatches(a, b, newestFirst));
    const expanded = isExpanded(state);
    return { state, title, total: all.length, expanded, data: expanded ? all : all.slice(0, pageSize) };
  }).filter((s) => s.total > 0);
}
