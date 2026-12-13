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

/** The one message the server sends: the full current list for a sport. */
export type Update = { sport: Sport; matches: Match[] };
