/// <reference types="node" />
// Node types are referenced here only, so app code cannot use Node globals by accident.
// Run with `npm test` (Node's built-in runner executes TypeScript directly).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Match, Team } from '../types.ts';
import { buildSections, compareMatches, searchSection } from './sections.ts';
import { splitScore, statusLine } from './format.ts';
import { applyUpdate, parseUpdate } from './protocol.ts';
import { toggled } from './favourites.ts';
import { searchRank } from './search.ts';
import { readFileSync } from 'node:fs';
import { parseScoreboard, runRate, smallLogo } from './espn.ts';

function m(id: string, over: Partial<Match> = {}): Match {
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

function team(name: string, abbr = ''): Team {
  return { name, abbr, score: '', winner: false };
}

test('order is by priority, then start time, then id', () => {
  const ms = [
    m('b'),
    m('a'),
    m('early', { start: '2026-12-13T08:00:00Z' }),
    m('india', { priority: 0, start: '2026-12-13T12:00:00Z' }),
  ];
  assert.deepEqual(ms.sort((x, y) => compareMatches(x, y)).map((x) => x.id), ['india', 'early', 'a', 'b']);
});

test('order does not depend on the order the server listed matches in', () => {
  const ms = [m('a'), m('b'), m('c'), m('d', { priority: 1 })];
  const ids = (list: Match[]) => buildSections(list, () => true)[0].data.map((x) => x.id);
  assert.deepEqual(ids(ms), ids([...ms].reverse()));
});

test('sections: Live, Upcoming, Results; empty ones dropped; results newest first', () => {
  const s = buildSections(
    [
      m('old', { state: 'post', start: '2026-12-12T10:00:00Z' }),
      m('new', { state: 'post', start: '2026-12-13T10:00:00Z' }),
      m('live'),
    ],
    () => false,
  );
  assert.deepEqual(s.map((x) => x.title), ['Live', 'Results']);
  assert.deepEqual(s[1].data.map((x) => x.id), ['new', 'old']);
});

test('collapsed sections show a page; expanded show everything', () => {
  const ms = Array.from({ length: 12 }, (_, i) => m(String(i).padStart(2, '0')));
  const [collapsed] = buildSections(ms, () => false);
  assert.equal(collapsed.data.length, 5);
  assert.equal(collapsed.total, 12);
  const [expanded] = buildSections(ms, () => true);
  assert.equal(expanded.data.length, 12);
});

test('favourite teams and leagues come first, exact names only', () => {
  const ms = [
    m('top', { priority: 0 }),
    m('sc', { teams: [team('Barcelona SC')] }),
    m('barca', { teams: [team('Barcelona')] }),
    m('epl', { league: 'English Premier League' }),
  ];
  const favs = new Set(['Barcelona', 'English Premier League']);
  assert.deepEqual(buildSections(ms, () => true, favs)[0].data.map((x) => x.id), ['barca', 'epl', 'top', 'sc']);
});

test('toggled adds a name, then removes it', () => {
  const once = toggled(new Set(), 'Chelsea');
  assert.ok(once.has('Chelsea'));
  assert.equal(toggled(once, 'Chelsea').size, 0);
});

test('search ignores case and accents, and needs every word', () => {
  const derby = m('x', { league: 'Spanish LALIGA', teams: [team('Atlético de Madrid', 'ATM'), team('Real Madrid', 'RMA')] });
  for (const q of ['atletico', 'REAL madrid', 'laliga rma']) assert.notEqual(searchRank(derby, q), undefined, q);
  for (const q of ['barcelona', 'real betis']) assert.equal(searchRank(derby, q), undefined, q);
});

test('search is one list: exact team, then partial name, then league-only, across states', () => {
  const ms = [
    m('aleague', { state: 'post', league: 'Australian A-League Men', teams: [team('Perth Glory'), team('Melbourne City')] }),
    m('state', { state: 'pre', teams: [team('South Australia Women'), team('Western Australia Women')] }),
    m('test', { state: 'post', start: '2026-12-09T02:20:00Z', teams: [team('Australia'), team('New Zealand')] }),
    m('other', { teams: [team('India'), team('England')] }),
  ];
  const [s] = searchSection(ms, 'Australia');
  assert.equal(s.title, '3 matches');
  assert.deepEqual(s.data.map((x) => x.id), ['test', 'state', 'aleague']);
  assert.deepEqual(searchSection(ms, 'brazil'), []);
});

test('updates: a full one replaces the list, a partial one merges by id', () => {
  const list = [m('1', { status: 'a' }), m('2', { status: 'a' }), m('3', { status: 'a' })];
  const merged = applyUpdate(list, { sport: 'cricket', full: false, matches: [m('2', { status: 'b' }), m('4')], removed: ['3'] });
  assert.deepEqual(merged.map((x) => `${x.id}${x.status}`), ['1a', '2b', '4']);
  assert.deepEqual(applyUpdate(list, { sport: 'cricket', full: true, matches: [m('9')], removed: [] }).map((x) => x.id), ['9']);
});

test('splitScore', () => {
  assert.deepEqual(splitScore('52/4 (9.4/20 ov, target 189)'), ['52/4', '9.4/20 ov, target 189']);
  assert.deepEqual(splitScore('173 & 78/1 (24 ov)'), ['173 & 78/1', '24 ov']);
  assert.deepEqual(splitScore('2'), ['2', '']);
  assert.deepEqual(splitScore(''), ['', '']);
});

test('statusLine shows the source text once an upcoming start time has passed', () => {
  const now = Date.parse('2026-12-13T12:00:00Z');
  const delayed = m('x', { state: 'pre', start: '2026-12-13T04:30:00Z', status: 'Starts at 09:30 local time' });
  assert.equal(statusLine(delayed, now), 'Starts at 09:30 local time');
  const later = m('y', { state: 'pre', start: '2026-12-14T12:00:00Z', status: 'Scheduled' });
  assert.notEqual(statusLine(later, now), 'Scheduled');
  assert.equal(statusLine(m('z', { status: "16'" }), now), "16'");
});

test('parseUpdate rejects malformed messages', () => {
  assert.deepEqual(parseUpdate('{"sport":"cricket","matches":[]}'), { sport: 'cricket', full: false, matches: [], removed: [] });
  assert.equal(parseUpdate('{"sport":"cricket","full":true,"matches":[]}')?.full, true);
  for (const bad of ['not json', 'null', '{"sport":"chess","matches":[]}', '{"sport":"cricket"}']) {
    assert.equal(parseUpdate(bad), null, bad);
  }
});

// The phone's ESPN reader is a port of the server's: these mirror server/internal/espn/parse_test.go.
const fixture = (name: string) =>
  JSON.parse(readFileSync(new URL(`../../../server/internal/espn/testdata/${name}.json`, import.meta.url), 'utf8'));

test('espn: cricket fixes match the server', () => {
  const byTeam = new Map(parseScoreboard('cricket', fixture('cricket')).map((x) => [x.teams[0].name, x]));
  for (const [team, state, status, priority] of [
    ['India', 'in', 'India batting · RR 6.98', 0],
    ['South Africa A', 'in', 'England Lions batting · RR 3.25', 3],
    ['Pakistan Under-19s', 'pre', 'Starts at 09:30 local time', 2],
    ['Indonesia Women Under-19s', 'post', 'Match tied (INA-WMN U19 won the one-over eliminator)', 3],
  ] as const) {
    const x = byTeam.get(team);
    assert.deepEqual([x?.state, x?.status, x?.priority], [state, status, priority], team);
  }
});

test('espn: football puts the home side first, and error bodies throw', () => {
  const [x] = parseScoreboard('football', fixture('football'));
  assert.equal(x.state, 'in');
  assert.equal(x.teams[0].score, '0');
  assert.throws(() => parseScoreboard('football', { code: 2502, detail: 'http error: bad gateway' }));
});

test('espn: run rate and logos', () => {
  assert.equal(runRate('173 & 78/1 (24 ov)'), 78 / 24);
  assert.equal(runRate('0/0 (0 ov)'), undefined);
  assert.equal(
    smallLogo('https://a.espncdn.com/i/teamlogos/countries/500/usa.png'),
    'https://a.espncdn.com/combiner/i?h=64&img=%2Fi%2Fteamlogos%2Fcountries%2F500%2Fusa.png&w=64',
  );
  assert.equal(smallLogo('https://example.com/x.png'), 'https://example.com/x.png');
});
