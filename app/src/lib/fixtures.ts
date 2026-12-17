// Test data shared by the unit tests.
import type { Match } from '../types.ts';

/** A live cricket match with no teams; override any field. */
export function m(id: string, over: Partial<Match> = {}): Match {
  return {
    id,
    sport: 'cricket',
    league: 'L',
    title: '',
    state: 'in',
    status: '',
    start: '2026-12-13T10:00:00Z',
    priority: 3,
    teams: [],
    ...over,
  };
}
