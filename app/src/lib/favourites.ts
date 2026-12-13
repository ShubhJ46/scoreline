import type { Match } from '../types';

/** Team and league names exactly as the server sends them ("Barcelona" is not "Barcelona SC"). */
export type Favourites = ReadonlySet<string>;

/** What a fresh install starts with; starring and unstarring changes it from there. */
export const DEFAULT_FAVOURITES: readonly string[] = [
  'Real Madrid',
  'Barcelona',
  'Chelsea',
  'Manchester United',
  'English Premier League',
  'Spanish LALIGA',
];

export function isFavourite(match: Match, favourites: Favourites): boolean {
  return favourites.has(match.league) || match.teams.some((t) => favourites.has(t.name));
}

/** Returns a new set with name added, or removed if it was already there. */
export function toggled(favourites: Favourites, name: string): Favourites {
  const next = new Set(favourites);
  if (!next.delete(name)) next.add(name);
  return next;
}
