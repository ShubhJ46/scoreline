import type { Sport, Update } from '../types';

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
  const { sport, matches } = msg as Partial<Update>;
  if (!SPORTS.includes(sport as Sport) || !Array.isArray(matches)) return null;
  return { sport: sport as Sport, matches };
}
