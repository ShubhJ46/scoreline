import Constants from 'expo-constants';

// In development the phone reaches the server on the machine running Expo (hostUri is "192.168.x.y:8081").
// For a standalone build, set EXPO_PUBLIC_SERVER_URL to the deployed server, e.g. wss://scoreline.example.com.
const devHost = Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost';
export const SERVER_URL = process.env.EXPO_PUBLIC_SERVER_URL ?? `ws://${devHost}:8080`;

export const RECONNECT_DELAY_MS = 3000;
