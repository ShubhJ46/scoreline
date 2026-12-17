// Reads ESPN's scoreboard straight from the phone, for when the server can't be reached. A port of
// server/internal/espn (parse.go, cricket.go, client.go) and match/rank.go: change both sides together.
// No URL or URLSearchParams here: React Native's versions lack most of their getters.

import type { Match, MatchState, Sport, Team } from '../types';

const BASE = 'https://site.api.espn.com/apis/personalized/v2/scoreboard/header';
const ESPN_SPORT: Record<Sport, string> = { cricket: 'cricket', football: 'soccer' };
const DAY_MS = 24 * 60 * 60 * 1000;
// Dated days are refreshed far less often than ESPN's current day. Today's UTC date can have live matches
// (ESPN's day runs on US time, hours behind), but the server refetches it every poll; here that would double
// the mobile data, so the fallback accepts scores up to 10 minutes old in the hours before ESPN rolls over.
const DATED_TTL_MS = 10 * 60 * 1000;
const DATED_RETRY_MS = 60 * 1000;

type Competitor = {
  id?: string;
  displayName?: string;
  abbreviation?: string;
  homeAway?: string;
  logo?: string;
  score?: string;
  winner?: boolean;
};

type EspnEvent = {
  id: string;
  date: string;
  status: string; // "pre" | "in" | "post"
  summary?: string;
  description?: string;
  altGameNote?: string;
  link?: string;
  class?: { internationalClassId?: string };
  fullStatus?: { summary?: string; longSummary?: string; battingTeamId?: number; type?: { shortDetail?: string } };
  competitors?: Competitor[];
};

type Feed = {
  code?: number;
  detail?: string;
  sports?: { leagues?: { name: string; slug: string; events?: EspnEvent[] }[] }[];
};

/** Yesterday's, today's and tomorrow's matches for sport. Fails only if ESPN's current-day request fails. */
export async function fetchEspn(sport: Sport): Promise<Match[]> {
  // UTC dates, as the server uses.
  const day = (offset: number) => new Date(Date.now() + offset * DAY_MS).toISOString().slice(0, 10).replaceAll('-', '');
  const [out, ...dated] = await Promise.all([fetchDay(sport), ...[0, -1, 1].map((n) => datedDay(sport, day(n)))]);
  const seen = new Set(out.map((m) => m.id));
  for (const list of dated) {
    for (const m of list) {
      if (!seen.has(m.id)) {
        seen.add(m.id);
        out.push(m);
      }
    }
  }
  return out;
}

// ponytail: never pruned; three entries per sport per day the app stays open.
const datedCache = new Map<string, { matches: Match[]; expires: number }>();

async function datedDay(sport: Sport, date: string): Promise<Match[]> {
  const key = `${sport}:${date}`;
  const hit = datedCache.get(key);
  if (hit && Date.now() < hit.expires) return hit.matches;
  try {
    const matches = await fetchDay(sport, date);
    datedCache.set(key, { matches, expires: Date.now() + DATED_TTL_MS });
    return matches;
  } catch {
    datedCache.set(key, { matches: hit?.matches ?? [], expires: Date.now() + DATED_RETRY_MS });
    return hit?.matches ?? [];
  }
}

async function fetchDay(sport: Sport, date?: string): Promise<Match[]> {
  const dates = date ? `&dates=${date}` : ''; // none: ESPN's current day, with live multi-day matches
  const res = await fetch(`${BASE}?sport=${ESPN_SPORT[sport]}&lang=en&region=in&limit=300${dates}`);
  if (!res.ok) throw new Error(`ESPN ${sport}: HTTP ${res.status}`);
  return parseScoreboard(sport, await res.json());
}

/** Turns a header scoreboard response into normalized, ranked matches, as the server does. */
export function parseScoreboard(sport: Sport, feed: Feed): Match[] {
  // An error body (HTTP 200 with {"code":2502,...}) would otherwise read as "no matches".
  if (!feed.sports?.length) throw new Error(`ESPN ${sport}: no scoreboard (code ${feed.code}: ${feed.detail})`);
  return feed.sports.flatMap((s) =>
    (s.leagues ?? []).flatMap((l) => (l.events ?? []).map((e) => normalize(sport, l.name, l.slug, e))),
  );
}

function normalize(sport: Sport, league: string, leagueCode: string, e: EspnEvent): Match {
  const competitors = e.competitors ?? [];
  const m: Match = {
    id: e.id,
    sport,
    league,
    title: '',
    state: e.status as MatchState,
    status: '',
    start: e.date,
    priority: 0,
    teams: teams(sport, competitors),
    ...(e.link ? { link: e.link } : {}),
  };
  let international = false;
  if (sport === 'cricket') {
    m.title = e.description ?? '';
    m.status = e.fullStatus?.summary ?? '';
    const cls = e.class?.internationalClassId ?? '';
    international = cls !== '' && cls !== '0';
    const battingId = String(e.fullStatus?.battingTeamId ?? 0);
    const batting = competitors.find((c) => c.id === battingId)?.displayName ?? '';
    fixCricket(m, e.summary ?? '', e.fullStatus?.longSummary ?? '', batting);
  } else {
    m.title = e.altGameNote ?? '';
    m.status = e.fullStatus?.type?.shortDetail ?? '';
  }
  if (m.status === '') m.status = e.summary ?? ''; // e.g. "Postponed"
  m.priority = rank(m, leagueCode, international);
  return m;
}

// ESPN's order for cricket; home side first for football, as scorelines read.
function teams(sport: Sport, cs: Competitor[]): Team[] {
  const out: Team[] = [];
  for (const c of cs) {
    const logo = smallLogo(c.logo ?? '');
    const t: Team = {
      name: c.displayName ?? '',
      abbr: c.abbreviation ?? '',
      ...(logo ? { logo } : {}),
      score: c.score ?? '',
      winner: c.winner === true,
    };
    if (sport === 'football' && c.homeAway === 'home') out.unshift(t);
    else out.push(t);
  }
  return out;
}

const LOGO_HOST = 'https://a.espncdn.com';

/** ESPN's 500 px logos through its resizer at 64 px, as the server does. Other URLs pass through. */
function smallLogo(logo: string): string {
  if (!logo.startsWith(`${LOGO_HOST}/`) || logo.includes('?')) return logo;
  return `${LOGO_HOST}/combiner/i?h=64&img=${encodeURIComponent(logo.slice(LOGO_HOST.length))}&w=64`;
}

// ESPN marks a cricket match "in" from the toss to the end of its last scheduled day, and while live the
// status is often just the toss. See server/internal/espn/cricket.go.
function fixCricket(m: Match, eventSummary: string, longSummary: string, batting: string): void {
  if (m.state !== 'in') return;
  if (eventSummary === 'Result') m.state = 'post';
  else if (!m.teams.some((t) => t.score !== '')) m.state = 'pre';
  else if (longSummary.includes('won the toss')) m.status = battingStatus(m.teams, batting) || m.status;
}

function battingStatus(teams: Team[], batting: string): string {
  // battingTeamId is often 0 in multi-day games; then the side whose score shows overs is in.
  const bat = teams.findLast((t) => t.name === batting || (batting === '' && t.score.includes(' ov')));
  if (!bat) return '';
  const rr = runRate(bat.score);
  return rr === undefined ? `${bat.name} batting` : `${bat.name} batting · RR ${rr.toFixed(2)}`;
}

// An innings with overs: "284/3 (40.4/50 ov)", "78/1 (24 ov)", "52/4 (9.4/20 ov, target 189)".
const INNINGS = /(\d+)(?:\/\d+)?\s*\((\d+)(?:\.(\d))?(?:\/\d+)?\s*ov/g;

/** The last innings' runs per over; 40.4 overs is 40 4/6. */
function runRate(score: string): number | undefined {
  const last = [...score.matchAll(INNINGS)].at(-1);
  if (!last) return undefined;
  const overs = Number(last[2]) + Number(last[3] ?? 0) / 6;
  return overs === 0 ? undefined : Number(last[1]) / overs;
}

const TOP_FOOTBALL = new Set(['uefa.champions', 'eng.1', 'esp.1']);

// Mirrors match.Rank: cricket India > IPL > internationals > rest; football FIFA > UCL/EPL/LaLiga > rest.
function rank(m: Match, leagueCode: string, international: boolean): number {
  if (m.sport === 'football') return leagueCode.startsWith('fifa.') ? 0 : TOP_FOOTBALL.has(leagueCode) ? 1 : 2;
  if (m.teams.some((t) => t.name === 'India' || t.name.startsWith('India '))) return 0;
  if (m.league.includes('Indian Premier League')) return 1;
  return international ? 2 : 3;
}
