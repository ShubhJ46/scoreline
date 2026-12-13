/// <reference types="node" />
// Node types are referenced here only, so app code cannot use Node globals by accident.
// Run with `npm test` (Node's built-in runner executes TypeScript directly).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Match } from '../types.ts';
import { buildSections, compareMatches } from './sections.ts';
import { splitScore, statusLine } from './format.ts';
import { parseUpdate } from './protocol.ts';
import { toggled } from './favourites.ts';
import { searchRank } from './search.ts';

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
  const [collapsed] = buildSections(ms, () => false, new Set(), undefined, 5);
  assert.equal(collapsed.data.length, 5);
  assert.equal(collapsed.total, 12);
  const [expanded] = buildSections(ms, () => true, new Set(), undefined, 5);
  assert.equal(expanded.data.length, 12);
});

test('favourite teams and leagues come first, exact names only', () => {
  const team = (name: string) => ({ name, abbr: '', score: '', winner: false });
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
  const team = (name: string, abbr = '') => ({ name, abbr, score: '', winner: false });
  const derby = m('x', { league: 'Spanish LALIGA', teams: [team('Atlético de Madrid', 'ATM'), team('Real Madrid', 'RMA')] });
  for (const q of ['atletico', 'REAL madrid', 'laliga rma']) assert.notEqual(searchRank(derby, q), undefined, q);
  for (const q of ['barcelona', 'real betis']) assert.equal(searchRank(derby, q), undefined, q);
});

test('search ranks an exact team above a partial name above a league-only match', () => {
  const team = (name: string) => ({ name, abbr: '', score: '', winner: false });
  const ms = [
    m('aleague', { league: 'Australian A-League Men', teams: [team('Perth Glory'), team('Melbourne City')] }),
    m('state', { teams: [team('South Australia Women'), team('Western Australia Women')] }),
    m('test', { start: '2026-12-09T02:20:00Z', teams: [team('Australia'), team('New Zealand')] }),
  ];
  const rank = (x: Match) => searchRank(x, 'Australia')!;
  assert.deepEqual(buildSections(ms, () => true, new Set(), rank)[0].data.map((x) => x.id), ['test', 'state', 'aleague']);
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
  assert.deepEqual(parseUpdate('{"sport":"cricket","matches":[]}'), { sport: 'cricket', matches: [] });
  for (const bad of ['not json', 'null', '{"sport":"chess","matches":[]}', '{"sport":"cricket"}']) {
    assert.equal(parseUpdate(bad), null, bad);
  }
});
