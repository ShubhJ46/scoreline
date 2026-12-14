import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * A small on-device log of connection events, for working out afterwards why scores stopped. It keeps the
 * last MAX entries across restarts; tap the status in the header to read it. Also printed to logcat.
 */
export type LogEntry = { at: number; msg: string };

const KEY = 'log';
const MAX = 300;

let entries: LogEntry[] = [];
const listeners = new Set<() => void>();
let saveTimer: ReturnType<typeof setTimeout> | undefined;

const changed = () => listeners.forEach((l) => l());

AsyncStorage.getItem(KEY)
  .then((saved) => {
    if (saved) entries = [...(JSON.parse(saved) as LogEntry[]), ...entries].slice(-MAX);
    changed();
  })
  .catch(() => {});

export function log(msg: string): void {
  console.log(`[scoreline] ${msg}`);
  entries = [...entries, { at: Date.now(), msg }].slice(-MAX);
  changed();
  clearTimeout(saveTimer); // events come in bursts; write once they settle
  saveTimer = setTimeout(() => AsyncStorage.setItem(KEY, JSON.stringify(entries)).catch(() => {}), 2000);
}

export function clearLog(): void {
  entries = [];
  changed();
  AsyncStorage.removeItem(KEY).catch(() => {});
}

export const logStore = {
  subscribe: (l: () => void) => {
    listeners.add(l);
    return () => listeners.delete(l);
  },
  get: () => entries,
};
