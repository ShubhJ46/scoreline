import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { DIRECT_POLL_MS, RECONNECT_DELAY_MS, SERVER_SILENCE_MS, SERVER_URL } from '../config';
import { fetchEspn } from '../lib/espn';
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
    let silence: ReturnType<typeof setTimeout> | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let direct: ReturnType<typeof setInterval> | undefined; // set while reading ESPN directly
    let polling = false;

    const pollEspn = async () => {
      // Skip in the background (no data or battery spent), and don't stack polls on a slow link.
      if (polling || AppState.currentState !== 'active') return;
      polling = true;
      await Promise.all(
        SPORTS.map(async (sport) => {
          try {
            const list = await fetchEspn(sport);
            if (!direct) return; // the server came back meanwhile; its list wins
            setMatches((prev) => ({ ...prev, [sport]: list }));
            setSource('espn');
          } catch {
            // ESPN unreachable too (no network): keep what's on screen and try again next poll
          }
        }),
      );
      polling = false;
    };

    // A sleeping Mac leaves the connection open but silent; the server sends something at least every 20 s.
    const expectWord = (socket: WebSocket) => {
      clearTimeout(silence);
      silence = setTimeout(() => {
        ws = undefined; // so the close below, which can take a minute on a dead link, is ignored
        socket.close();
        lost(true);
      }, SERVER_SILENCE_MS);
    };

    const connect = () => {
      const socket = new WebSocket(`${SERVER_URL}/ws`);
      ws = socket;
      socket.onopen = () => {
        failures = 0;
        clearInterval(direct);
        direct = undefined;
        setSource('server');
        expectWord(socket);
      };
      socket.onmessage = (e) => {
        expectWord(socket);
        const update = parseUpdate(String(e.data)); // null for a heartbeat
        if (update) setMatches((prev) => ({ ...prev, [update.sport]: applyUpdate(prev[update.sport], update) }));
      };
      socket.onclose = () => {
        if (ws === socket) lost(false);
      };
    };

    // The server is gone. A dropped connection (a server restart, a network change) gets one quick retry
    // before the phone reads ESPN itself; a silent one has already been given 45 s.
    const lost = (silent: boolean) => {
      ws = undefined;
      clearTimeout(silence);
      if (!direct && (silent || ++failures > 1)) {
        setSource(null);
        direct = setInterval(pollEspn, DIRECT_POLL_MS);
        pollEspn();
      }
      retry = setTimeout(connect, direct ? DIRECT_POLL_MS : RECONNECT_DELAY_MS);
    };

    connect();
    return () => {
      const socket = ws;
      ws = undefined; // so its onclose doesn't start a reconnect
      clearTimeout(silence);
      clearTimeout(retry);
      clearInterval(direct);
      socket?.close();
    };
  }, []);

  return { matches, source };
}
