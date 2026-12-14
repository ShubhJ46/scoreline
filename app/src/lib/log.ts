// A small on-device log of connection events, for working out afterwards why scores stopped. It keeps the
// newest MAX entries across restarts; tap the status in the header to read it. Also printed to logcat.
import AsyncStorage from '@react-native-async-storage/async-storage';

export type LogEntry = { at: number; msg: string };

const KEY = 'log';
const MAX = 300;

let entries: LogEntry[] = []; // newest first
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const changed = () => listeners.forEach((l) => l());

AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (saved) entries = [...entries, ...(JSON.parse(saved) as LogEntry[])].slice(0, MAX);
    changed();
  })
  .catch(() => {});

export function log(msg: string): void {
  console.log(`[scoreline] ${msg}`);
  entries = [{ at: Date.now(), msg }, ...entries].slice(0, MAX);
  changed();
  clearTimeout(saveTimer); // events come in bursts; write once they settle
  saveTimer = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(entries)).catch(() => {}), 2000);
}

export function clearLog(): void {
  entries = [];
  changed();
  AsyncStorage.removeItem(KEY).catch(() => {});
}

/** For useSyncExternalStore. */
export function subscribeLog(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const getLog = (): readonly LogEntry[] => entries;
