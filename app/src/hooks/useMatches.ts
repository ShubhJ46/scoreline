import { useEffect, useState } from 'react';
import { RECONNECT_DELAY_MS, SERVER_URL } from '../config';
import { applyUpdate, parseUpdate } from '../lib/protocol';
import type { Match, Sport } from '../types';

export type MatchesBySport = Record<Sport, Match[]>;

/**
 * Subscribes to the server's live match stream. The server sends a full list per sport on connect, then
 * only the matches that change; this applies each and reconnects whenever the connection drops (the server
 * also drops a client that falls behind, and the reconnect starts it again from a full list).
 */
export function useMatches(): { matches: MatchesBySport; connected: boolean } {
  const [matches, setMatches] = useState<MatchesBySport>({ cricket: [], football: [] });
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let ws: WebSocket;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let unmounted = false;

    const connect = () => {
      ws = new WebSocket(`${SERVER_URL}/ws`);
      ws.onopen = () => setConnected(true);
      ws.onmessage = (e) => {
        const update = parseUpdate(String(e.data));
        if (update) setMatches((prev) => ({ ...prev, [update.sport]: applyUpdate(prev[update.sport], update) }));
      };
      ws.onclose = () => {
        setConnected(false);
        if (!unmounted) retry = setTimeout(connect, RECONNECT_DELAY_MS); // server restart, network change
      };
    };

    connect();
    return () => {
      unmounted = true;
      clearTimeout(retry);
      ws.close();
    };
  }, []);

  return { matches, connected };
}
