// Mirrors Match/Team in server/espn.go. Change both together.
export type Sport = 'cricket' | 'football';

export type Team = {
  name: string;
  abbr: string;
  logo?: string;
  score: string;
  winner: boolean;
};

export type Match = {
  id: string;
  sport: Sport;
  league: string;
  title: string;
  state: 'pre' | 'in' | 'post';
  status: string;
  start: string; // ISO time
  priority: number; // 0 shows first within a section
  teams: Team[];
  link?: string;
};

export type Update = { sport: Sport; matches: Match[] };
