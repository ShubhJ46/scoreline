import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { CONNECT_TIMEOUT_MS, DIRECT_POLL_MS, RECONNECT_DELAY_MS, SERVER_SILENCE_MS, SERVER_URL } from '../config';
import { fetchEspn } from '../lib/espn';
import { log } from '../lib/log';
import { applyUpdate, parseUpdate, SPORTS } from '../lib/protocol';
import type { Match, Sport } from '../types';

export type MatchesBySport = Record<Sport, Match[]>;

/** Where the scores on screen are coming from right now; null while neither works. */
export type Source = 'server' | 'espn' | null;

/**
 * Subscribes to the server's live match stream: a full list per sport on connect, then only the matches that
 * change, and a heartbeat when it's quiet. While the server can't be reached (the Mac asleep, say), the phone
 * reads ESPN itself every DIRECT_POLL_MS, and keeps trying the server until it answers again.
 */
export function useMatches(): { matches: MatchesBySport; source: Source } {
  const [matches, setMatches] = useState<MatchesBySport>({ cricket: [], football: [] });
  const [source, setSource] = useState<Source>(null);

  useEffect(() => {
    let ws: WebSocket | undefined;
    let failures = 0; // connection attempts since the server last answered
    let deadline: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let direct: ReturnType<typeof setInterval> | undefined; // set while reading ESPN directly
    let polling = false;
    const espnResult: Partial<Record<Sport, string>> = {}; // last outcome per sport, to log only changes

    const pollEspn = async () => {
      // Skip in the background (no data or battery spent), and don't stack polls on a slow link.
      if (polling || AppState.currentState !== 'active') return;
      polling = true;
      await Promise.all(
        SPORTS.map(async (sport) => {
          let result: string;
          try {
            const list = await fetchEspn(sport);
            result = 'ok';
            if (direct) {
              setMatches((prev) => ({ ...prev, [sport]: list }));
              setSource('espn');
            } // else the server came back meanwhile; its list wins
          } catch (e) {
            result = `failed: ${e instanceof Error ? e.message : String(e)}`; // keep what's on screen
          }
          if (espnResult[sport] !== result) log(`ESPN ${sport}: ${result}`);
          espnResult[sport] = result;
        }),
      );
      polling = false;
    };

    // Give up on a socket that says nothing for ms: an attempt that hangs (a sleeping Mac behind Funnel can
    // leave it hanging), or an open connection gone silent (the server sends something at least every 20 s).
    const giveUpAfter = (socket: WebSocket, ms: number) => {
      clearTimeout(deadline);
      deadline = setTimeout(() => {
        log(`server: nothing for ${ms / 1000} s, giving up on this connection`);
        ws = undefined; // so the close below, which can take a minute on a dead link, is ignored
        socket.close();
        lost(true);
      }, ms);
    };

    const connect = () => {
      const socket = new WebSocket(`${SERVER_URL}/ws`);
      ws = socket;
      giveUpAfter(socket, CONNECT_TIMEOUT_MS);
      socket.onopen = () => {
        if (ws !== socket) {
          socket.close(); // one we gave up on, finally connecting; the retry opens a fresh one
          return;
        }
        log('server: connected');
        failures = 0;
        clearInterval(direct);
        direct = undefined;
        setSource('server');
        giveUpAfter(socket, SERVER_SILENCE_MS);
      };
      socket.onmessage = (e) => {
        if (ws !== socket) return;
        giveUpAfter(socket, SERVER_SILENCE_MS);
        const update = parseUpdate(String(e.data)); // null for a heartbeat
        if (update) setMatches((prev) => ({ ...prev, [update.sport]: applyUpdate(prev[update.sport], update) }));
      };
      socket.onerror = (e) => {
        if (ws === socket) log(`server: error ${(e as { message?: string }).message ?? ''}`.trim());
      };
      socket.onclose = (e) => {
        if (ws !== socket) return;
        log(`server: closed (code ${e.code}${e.reason ? `, ${e.reason}` : ''})`);
        lost(false);
      };
    };

    // The server is gone. A dropped connection (a server restart, a network change) gets one quick retry
    // before the phone reads ESPN itself; a silent or hung one has already had its chance.
    const lost = (silent: boolean) => {
      ws = undefined;
      clearTimeout(deadline);
      if (!direct && (silent || ++failures > 1)) {
        log('reading ESPN directly until the server answers');
        setSource(null);
        direct = setInterval(pollEspn, DIRECT_POLL_MS);
        pollEspn();
      }
      retry = setTimeout(connect, direct ? DIRECT_POLL_MS : RECONNECT_DELAY_MS);
    };

    const appState = AppState.addEventListener('change', (state) => {
      log(`app: ${state}`);
      if (state === 'active' && direct) pollEspn(); // don't make the user wait for the next poll
    });

    log('app: started');
    connect();
    return () => {
      const socket = ws;
      ws = undefined; // so its onclose doesn't start a reconnect
      clearTimeout(deadline);
      clearTimeout(retry);
      clearInterval(direct);
      appState.remove();
      socket?.close();
    };
  }, []);

  return { matches, source };
}
