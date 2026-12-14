import Constants from 'expo-constants';

// In development the phone reaches the server on the machine running Expo (hostUri is "192.168.x.y:8081").
// For a standalone build, set EXPO_PUBLIC_SERVER_URL to the deployed server, e.g. wss://scoreline.example.com.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
export const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? `ws://${devHost}:8080`;

export const RECONNECT_DELAY_MS = 3000;

// A connection attempt that hasn't opened by then is abandoned: one to a sleeping Mac behind Funnel can
// hang rather than fail.
export const CONNECT_TIMEOUT_MS = 10_000;
// With no word from the server for this long (it sends a heartbeat every 20 s), the app reads ESPN itself.
export const SERVER_SILENCE_MS = 45_000;
// How often the app reads ESPN while the server is unreachable: about 137 KB for both sports each time.
export const DIRECT_POLL_MS = 30_000;
