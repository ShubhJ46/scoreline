// The phone's connection to the server, and its fallback to ESPN, as plain code: React Native's pieces (the
// socket, AppState, the ESPN fetch, the log) come in as arguments, so tests drive it with fakes and mock timers.
import type { Match, Sport } from '../types';
import { applyUpdate, parseUpdate, SPORTS } from './protocol.ts';

// After a dropped connection, wait this long before the one quick retry.
export const RECONNECT_DELAY_MS = 3000;
// A connection attempt that hasn't opened by then is abandoned: one to a sleeping Mac behind Funnel can
// hang rather than fail.
export const CONNECT_TIMEOUT_MS = 10_000;
// With no word from the server for this long (it sends a heartbeat every 20 s), the app reads ESPN itself.
export const SERVER_SILENCE_MS = 45_000;
// How often the app reads ESPN while the server is unreachable: about 137 KB for both sports each time.
export const DIRECT_POLL_MS = 30_000;

export type MatchesBySport = Record<Sport, Match[]>;

/** Where the scores on screen are coming from right now; null while neither works. */
export type Source = 'server' | 'espn' | null;

/** What a socket reports. Events from an abandoned socket are ignored. */
export type SocketEvents = {
  open(): void;
  message(data: string): void;
  error(message: string): void;
  close(code: number, reason: string): void;
};

export type ConnectionDeps = {
  url: string;
  openSocket: (url: string, on: SocketEvents) => { close(): void };
  fetchEspn: (sport: Sport) => Promise<Match[]>;
  /** Whether the app is in the foreground: ESPN isn't polled otherwise, to save data and battery. */
  isActive: () => boolean;
  log: (msg: string) => void;
  /** Receives an updater for the match lists, as React's setState does. */
  onMatches: (update: (prev: MatchesBySport) => MatchesBySport) => void;
  onSource: (source: Source) => void;
};

/**
 * Subscribes to the server's live match stream: a full list per sport on connect, then only the matches that
 * change, and a heartbeat when it's quiet. While the server can't be reached (the Mac asleep, say), reads ESPN
 * itself every DIRECT_POLL_MS, and keeps trying the server until it answers again.
 */
export function startConnection(d: ConnectionDeps): { resume(): void; stop(): void } {
  let current: { close(): void } | undefined; // the socket in use; events from any other are ignored
  let failures = 0; // connection attempts since the server last answered
  let deadline: ReturnType<typeof setTimeout> | undefined;
  let retry: ReturnType<typeof setTimeout> | undefined;
  let direct: ReturnType<typeof setInterval> | undefined; // set while reading ESPN directly
  let polling = false;
  const espnResult: Partial<Record<Sport, string>> = {}; // last outcome per sport, to log only changes

  const pollEspn = async () => {
    // Don't stack polls on a slow link.
    if (polling || !d.isActive()) return;
    polling = true;
    await Promise.all(
      SPORTS.map(async (sport) => {
        let result: string;
        try {
          const list = await d.fetchEspn(sport);
          result = 'ok';
          if (direct) {
            d.onMatches((prev) => ({ ...prev, [sport]: list }));
            d.onSource('espn');
          } // else the server came back meanwhile; its list wins
        } catch (e) {
          result = `failed: ${e instanceof Error ? e.message : String(e)}`; // keep what's on screen
        }
        if (espnResult[sport] !== result) d.log(`ESPN ${sport}: ${result}`);
        espnResult[sport] = result;
      }),
    );
    polling = false;
  };

  // Abandon the current socket: its late events are ignored, and if it opens later, open closes it.
  const drop = () => {
    current?.close();
    current = undefined;
  };

  // Give up on the current socket if it says nothing for ms, whether still connecting or open.
  const giveUpAfter = (ms: number) => {
    clearTimeout(deadline);
    deadline = setTimeout(() => {
      d.log(`server: nothing for ${ms / 1000} s, giving up on this connection`);
      drop();
      lost(true);
    }, ms);
  };

  const connect = () => {
    const socket = d.openSocket(`${d.url}/ws`, {
      open: () => {
        // React Native can't cancel a socket that is still connecting, so one abandoned then is closed now.
        if (socket !== current) return socket.close();
        d.log('server: connected');
        failures = 0;
        clearInterval(direct);
        direct = undefined;
        d.onSource('server');
        giveUpAfter(SERVER_SILENCE_MS);
      },
      message: (data) => {
        if (socket !== current) return;
        giveUpAfter(SERVER_SILENCE_MS);
        const update = parseUpdate(data); // null for a heartbeat
        if (update) d.onMatches((prev) => ({ ...prev, [update.sport]: applyUpdate(prev[update.sport], update) }));
      },
      error: (message) => {
        if (socket === current) d.log(`server: error ${message}`.trim());
      },
      close: (code, reason) => {
        if (socket !== current) return;
        d.log(`server: closed (code ${code}${reason ? `, ${reason}` : ''})`);
        lost(false);
      },
    });
    current = socket;
    giveUpAfter(CONNECT_TIMEOUT_MS);
  };

  // The server is gone. A dropped connection (a server restart, a network change) gets one quick retry
  // before the phone reads ESPN itself; a silent or hung one has already had its chance.
  const lost = (silent: boolean) => {
    current = undefined;
    clearTimeout(deadline);
    if (!direct && (silent || ++failures > 1)) {
      d.log('reading ESPN directly until the server answers');
      d.onSource(null);
      direct = setInterval(pollEspn, DIRECT_POLL_MS);
      pollEspn();
    }
    retry = setTimeout(connect, direct ? DIRECT_POLL_MS : RECONNECT_DELAY_MS);
  };

  connect();
  return {
    /** The app came to the foreground: don't make the user wait for the next ESPN poll. */
    resume: () => {
      if (direct) pollEspn();
    },
    stop: () => {
      drop(); // so its close doesn't start a reconnect
      clearTimeout(deadline);
      clearTimeout(retry);
      clearInterval(direct);
    },
  };
}
