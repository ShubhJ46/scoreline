import { useEffect, useState } from 'react';
import { RECONNECT_DELAY_MS, SERVER_URL } from '../config';
import { parseUpdate } from '../lib/protocol';
import type { Match, Sport } from '../types';

export type MatchesBySport = Record<Sport, Match[]>;

/**
 * Subscribes to the server's live match stream. The server sends a full list per sport on connect and
 * whenever it changes; this keeps the latest of each and reconnects whenever the connection drops.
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
        if (update) setMatches((prev) => ({ ...prev, [update.sport]: update.matches }));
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
