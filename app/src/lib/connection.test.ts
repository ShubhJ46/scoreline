/// <reference types="node" />
// The connection's cases from real use: a hung connect, a drop, a silent server, the server coming back, and a
// socket that opens after it was given up on. Timers are mocked, so a test can skip ahead minutes at once.
import { afterEach, beforeEach, mock, test } from 'node:test';
import assert from 'node:assert/strict';
import type { Match, Sport } from '../types.ts';
import {
  CONNECT_TIMEOUT_MS,
  DIRECT_POLL_MS,
  RECONNECT_DELAY_MS,
  SERVER_SILENCE_MS,
  startConnection,
  type MatchesBySport,
  type SocketEvents,
  type Source,
} from './connection.ts';

type FakeSocket = { on: SocketEvents; closed: boolean };

function setup({ active = true } = {}) {
  const sockets: FakeSocket[] = [];
  const espnCalls: Sport[] = [];
  const logs: string[] = [];
  const state = { matches: { cricket: [], football: [] } as MatchesBySport, source: null as Source, active, espnDown: false };
  const connection = startConnection({
    url: 'wss://test',
    openSocket: (url, on) => {
      assert.equal(url, 'wss://test/ws');
      const s: FakeSocket = { on, closed: false };
      sockets.push(s);
      return { close: () => void (s.closed = true) };
    },
    fetchEspn: async (sport) => {
      espnCalls.push(sport);
      if (state.espnDown) throw new Error('offline');
      return [match(`espn-${sport}`, sport)];
    },
    isActive: () => state.active,
    log: (msg) => logs.push(msg),
    onMatches: (update) => void (state.matches = update(state.matches)),
    onSource: (source) => void (state.source = source),
  });
  const last = () => sockets[sockets.length - 1];
  return { sockets, espnCalls, logs, state, connection, last };
}

function match(id: string, sport: Sport = 'cricket'): Match {
  return { id, sport, league: 'L', title: '', state: 'in', status: '', start: '', teams: [] } as unknown as Match;
}

// Moves the mocked clock on, then lets the promises it started (ESPN fetches) settle.
async function tick(ms: number) {
  mock.timers.tick(ms);
  await new Promise((resolve) => setImmediate(resolve));
}

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval'] }));
afterEach(() => mock.timers.reset());

test('connection: applies the server stream and ignores heartbeats', () => {
  const { last, state } = setup();
  last().on.open();
  assert.equal(state.source, 'server');
  last().on.message(JSON.stringify({ sport: 'football', full: true, matches: [match('a', 'football')] }));
  last().on.message('{"heartbeat":true}');
  assert.deepEqual(
    state.matches.football.map((m) => m.id),
    ['a'],
  );
});

test('connection: a hung connect is given up on, and ESPN is read directly', async () => {
  const { sockets, espnCalls, state } = setup();
  await tick(CONNECT_TIMEOUT_MS);
  assert.equal(sockets[0].closed, true);
  assert.deepEqual(espnCalls.sort(), ['cricket', 'football']);
  assert.equal(state.source, 'espn');
  assert.deepEqual(
    state.matches.cricket.map((m) => m.id),
    ['espn-cricket'],
  );
  await tick(DIRECT_POLL_MS);
  assert.equal(sockets.length, 2, 'keeps trying the server');
  assert.equal(espnCalls.length, 4, 'and keeps polling ESPN');
});

test('connection: a dropped connection gets one quick retry before ESPN', async () => {
  const { sockets, espnCalls, last } = setup();
  last().on.open();
  last().on.close(1006, '');
  assert.equal(espnCalls.length, 0);
  await tick(RECONNECT_DELAY_MS);
  assert.equal(sockets.length, 2);
  last().on.close(1006, ''); // the retry fails too
  assert.equal(espnCalls.length, 2);
});

test('connection: a silent server is given up on; messages and heartbeats keep it alive', async () => {
  const { sockets, espnCalls, last } = setup();
  last().on.open();
  await tick(SERVER_SILENCE_MS - 1000);
  last().on.message('{"heartbeat":true}');
  await tick(SERVER_SILENCE_MS - 1000);
  assert.equal(espnCalls.length, 0);
  await tick(1000);
  assert.equal(sockets[0].closed, true);
  assert.equal(espnCalls.length, 2);
});

test('connection: when the server answers again, ESPN polling stops', async () => {
  const { espnCalls, state, last } = setup();
  await tick(CONNECT_TIMEOUT_MS);
  await tick(DIRECT_POLL_MS); // the retry is up
  last().on.open();
  assert.equal(state.source, 'server');
  const polls = espnCalls.length;
  await tick(SERVER_SILENCE_MS - 1000); // past the next poll, short of the silence limit
  assert.equal(espnCalls.length, polls);
});

test('connection: a socket that opens after being given up on is closed and ignored', async () => {
  const { sockets, state } = setup();
  const hung = sockets[0];
  await tick(CONNECT_TIMEOUT_MS);
  hung.closed = false;
  hung.on.open();
  assert.equal(hung.closed, true);
  assert.equal(state.source, 'espn');
  hung.on.close(1000, ''); // its close mustn't start another reconnect
  assert.equal(sockets.length, 1);
});

test('connection: ESPN is not read in the background, and is read at once on resume', async () => {
  const { espnCalls, state, connection } = setup({ active: false });
  await tick(CONNECT_TIMEOUT_MS + DIRECT_POLL_MS);
  assert.equal(espnCalls.length, 0);
  state.active = true;
  connection.resume();
  await tick(0);
  assert.equal(espnCalls.length, 2);
});

test('connection: a failed ESPN read keeps what is on screen, and is logged once', async () => {
  const { state, logs } = setup();
  await tick(CONNECT_TIMEOUT_MS);
  state.espnDown = true;
  await tick(DIRECT_POLL_MS);
  await tick(DIRECT_POLL_MS);
  assert.deepEqual(
    state.matches.cricket.map((m) => m.id),
    ['espn-cricket'],
  );
  assert.equal(logs.filter((l) => l === 'ESPN cricket: failed: offline').length, 1);
});

test('connection: stop closes the socket and schedules nothing more', async () => {
  const { sockets, last, connection } = setup();
  last().on.open();
  connection.stop();
  assert.equal(sockets[0].closed, true);
  sockets[0].on.close(1000, '');
  await tick(DIRECT_POLL_MS * 2);
  assert.equal(sockets.length, 1);
});
