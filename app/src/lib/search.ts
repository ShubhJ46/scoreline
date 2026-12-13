import type { Match } from '../types';

/** Lower case without accents, so "atletico" finds "Atlético". */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

/** True when every word of the query appears in the match's league, team names or abbreviations. */
export function matchesQuery(match: Match, query: string): boolean {
  const words = fold(query).split(/\s+/).filter(Boolean);
  const text = fold([match.league, ...match.teams.flatMap((t) => [t.name, t.abbr])].join(' '));
  return words.every((w) => text.includes(w));
}
