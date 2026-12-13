import type { Match } from '../types';

/** Lower case without accents, so "atletico" finds "Atlético". */
function fold(s: string): string {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
}

/**
 * How well a match fits the query, lower is better, or undefined when it doesn't match: every word must
 * appear in the league, a team name or an abbreviation.
 *   0  a team is named exactly the query    "australia" → Australia
 *   1  the team names hold every word       "australia" → South Australia Women
 *   2  it needs the league or an abbr       "australia" → an Australian A-League game
 */
export function searchRank(match: Match, query: string): number | undefined {
  const q = fold(query).trim();
  const words = q.split(/\s+/).filter(Boolean);
  const names = match.teams.map((t) => fold(t.name));
  const all = [fold(match.league), ...names, ...match.teams.map((t) => fold(t.abbr))].join(' ');
  if (!words.every((w) => all.includes(w))) return undefined;
  if (names.includes(q)) return 0;
  const teamText = names.join(' ');
  return words.every((w) => teamText.includes(w)) ? 1 : 2;
}
