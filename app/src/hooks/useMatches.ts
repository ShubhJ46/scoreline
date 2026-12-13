import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { DIRECT_POLL_MS, RECONNECT_DELAY_MS, SERVER_SILENCE_MS, SERVER_URL } from '../config';
import { fetchEspn } from '../lib/espn';
import { applyUpdate, parseUpdate } from '../lib/protocol';
import type { Match, Sport, Update } from '../types';

export type MatchesBySport = Record<Sport, Match[]>;

/** Where the scores on screen are coming from right now; null while neither works. */
export type Source = 'server' | 'espn' | null;

const SPORTS: readonly Sport[] = ['cricket', 'football'];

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
    let lastMessage = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let direct: ReturnType<typeof setInterval> | undefined; // set while reading ESPN directly
    let unmounted = false;

    const apply = (update: Update) =>
      setMatches((prev) => ({ ...prev, [update.sport]: applyUpdate(prev[update.sport], update) }));

    const pollEspn = async () => {
      if (AppState.currentState !== 'active') return; // no data or battery spent in the background
      for (const sport of SPORTS) {
        try {
          const list = await fetchEspn(sport);
          if (!direct) return; // the server came back meanwhile; its list wins
          apply({ sport, full: true, matches: list, removed: [] });
          setSource('espn');
        } catch {
          // ESPN unreachable too (no network): keep what's on screen and try again next poll
        }
      }
    };

    const connect = () => {
      const socket = new WebSocket(`${SERVER_URL}/ws`);
      ws = socket;
      socket.onopen = () => {
        lastMessage = Date.now();
        clearInterval(direct);
        direct = undefined;
        setSource('server');
      };
      socket.onmessage = (e) => {
        lastMessage = Date.now();
        const update = parseUpdate(String(e.data)); // null for a heartbeat
        if (update) apply(update);
      };
      socket.onclose = () => {
        if (ws === socket) lost();
      };
    };

    // The server is gone: read ESPN directly until a reconnect succeeds.
    const lost = () => {
      ws = undefined;
      if (unmounted) return;
      if (!direct) {
        setSource(null);
        direct = setInterval(pollEspn, DIRECT_POLL_MS);
        pollEspn();
      }
      retry = setTimeout(connect, RECONNECT_DELAY_MS);
    };

    // A sleeping Mac leaves the connection open but silent; the server sends something at least every 20 s.
    const watchdog = setInterval(() => {
      if (ws?.readyState === WebSocket.OPEN && Date.now() - lastMessage > SERVER_SILENCE_MS) {
        ws.close(); // its onclose may take a minute on a dead link, so don't wait for it
        lost();
      }
    }, 5000);

    connect();
    return () => {
      unmounted = true;
      clearTimeout(retry);
      clearInterval(direct);
      clearInterval(watchdog);
      ws?.close();
    };
  }, []);

  return { matches, source };
}
