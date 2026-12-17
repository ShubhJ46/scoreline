import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { SERVER_URL } from '../config';
import { startConnection, type MatchesBySport, type SocketEvents, type Source } from '../lib/connection';
import { fetchEspn } from '../lib/espn';
import { log } from '../lib/log';

/** Live matches per sport, and where they are coming from. The logic lives in lib/connection.ts. */
export function useMatches(): { matches: MatchesBySport; source: Source } {
  const [matches, setMatches] = useState<MatchesBySport>({ cricket: [], football: [] });
  const [source, setSource] = useState<Source>(null);

  useEffect(() => {
    log('app: started');
    const connection = startConnection({
      url: SERVER_URL,
      openSocket,
      fetchEspn,
      isActive: () => AppState.currentState === 'active',
      log,
      onMatches: setMatches,
      onSource: setSource,
    });
    const appState = AppState.addEventListener('change', (state) => {
      log(`app: ${state}`);
      if (state === 'active') connection.resume();
    });
    return () => {
      connection.stop();
      appState.remove();
    };
  }, []);

  return { matches, source };
}

function openSocket(url: string, on: SocketEvents): WebSocket {
  const ws = new WebSocket(url);
  ws.onopen = on.open;
  ws.onmessage = (e) => on.message(String(e.data));
  ws.onerror = (e) => on.error((e as { message?: string }).message ?? '');
  ws.onclose = (e) => on.close(e.code, e.reason);
  return ws;
}
