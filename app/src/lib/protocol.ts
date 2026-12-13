import type { Match, Sport, Update } from '../types';

const SPORTS: readonly Sport[] = ['cricket', 'football'];

/** Parses a server message, returning null for anything that isn't a well-formed Update. */
export function parseUpdate(raw: string): Update | null {
  let msg: unknown;
  try {
    msg = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof msg !== 'object' || msg === null) return null;
  const { sport, full = false, matches, removed = [] } = msg as Partial<Update>;
  if (!SPORTS.includes(sport as Sport) || !Array.isArray(matches) || !Array.isArray(removed)) return null;
  return { sport: sport as Sport, full: full === true, matches, removed };
}

/** The sport's list after an update: a full one replaces it, otherwise changes merge in by id. */
export function applyUpdate(current: Match[], update: Update): Match[] {
  if (update.full) return update.matches;
  const byId = new Map(current.map((m) => [m.id, m]));
  for (const id of update.removed) byId.delete(id);
  for (const m of update.matches) byId.set(m.id, m);
  return [...byId.values()];
}
