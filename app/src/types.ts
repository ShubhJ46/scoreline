// Mirrors server/internal/match/match.go and the hub's Update message. Change both sides together.

export type Sport = 'cricket' | 'football';

export type MatchState = 'pre' | 'in' | 'post';

export type Team = {
  name: string;
  abbr: string;
  logo?: string;
  score: string; // as the source formats it: "2", "284/3 (40.4/50 ov)"
  winner: boolean;
};

export type Match = {
  id: string;
  sport: Sport;
  league: string;
  title: string;
  state: MatchState;
  status: string; // "16'", "India batting · RR 7.05", "India won by 5 wkts"
  start: string; // ISO time
  priority: number; // 0 shows first within a section
  teams: Team[];
  link?: string;
};

/**
 * The server's message, besides a {"heartbeat":true} when it's quiet. A full update (on connect) is the
 * sport's whole list; otherwise matches are new or changed ones to add or replace by id, and removed lists
 * ids that are gone.
 */
export type Update = { sport: Sport; full: boolean; matches: Match[]; removed: string[] };
