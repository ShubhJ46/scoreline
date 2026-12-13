import { useEffect, useMemo, useState } from 'react';
import { Image, Linking, Pressable, SectionList, StyleSheet, Text, View } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import Constants from 'expo-constants';
import type { Match, Sport, Update } from './types';

// In development the phone reaches the server on the same machine that runs Expo (hostUri = "192.168.x.y:8081").
// For a standalone build, set EXPO_PUBLIC_SERVER_URL to the deployed server, e.g. wss://scoreline.example.com.
const SERVER_URL =
  process.env.EXPO_PUBLIC_SERVER_URL ?? `ws://${Constants.expoConfig?.hostUri?.split(':')[0] ?? 'localhost'}:8080`;

function useMatches() {
  const [data, setData] = useState<Record<Sport, Match[]>>({ cricket: [], football: [] });
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let ws: WebSocket;
    let retry: ReturnType<typeof setTimeout>;
    let stopped = false;
    const connect = () => {
      ws = new WebSocket(`${SERVER_URL}/ws`);
      ws.onopen = () => setConnected(true);
      ws.onmessage = (e) => {
        const u: Update = JSON.parse(e.data);
        setData((d) => ({ ...d, [u.sport]: u.matches }));
      };
      ws.onclose = () => {
        setConnected(false);
        if (!stopped) retry = setTimeout(connect, 3000); // server restarted or phone changed network
      };
    };
    connect();
    return () => {
      stopped = true;
      clearTimeout(retry);
      ws.close();
    };
  }, []);

  return { data, connected };
}

function sections(matches: Match[]) {
  const by = (state: Match['state']) => matches.filter((m) => m.state === state);
  const time = (m: Match) => Date.parse(m.start);
  return [
    { title: 'Live', data: by('in') },
    { title: 'Upcoming', data: by('pre').sort((a, b) => time(a) - time(b)) },
    { title: 'Results', data: by('post').sort((a, b) => time(b) - time(a)) },
  ].filter((s) => s.data.length > 0);
}

function MatchRow({ m }: { m: Match }) {
  const live = m.state === 'in';
  const when =
    m.state === 'pre'
      ? new Date(m.start).toLocaleString([], { weekday: 'short', hour: '2-digit', minute: '2-digit' })
      : m.status;
  return (
    <Pressable
      style={styles.card}
      onPress={() => m.link && Linking.openURL(m.link)}
      accessibilityRole="link"
      accessibilityLabel={`${m.teams.map((t) => `${t.name} ${t.score}`).join(' versus ')}, ${when}`}
    >
      <Text style={styles.league} numberOfLines={1}>
        {m.league}
      </Text>
      {m.teams.map((t) => (
        <View key={t.name} style={styles.teamRow}>
          {t.logo ? <Image source={{ uri: t.logo }} style={styles.logo} /> : <View style={styles.logo} />}
          <Text style={[styles.team, t.winner && styles.bold]} numberOfLines={1}>
            {t.name}
          </Text>
          <Text style={[styles.score, t.winner && styles.bold]}>{t.score}</Text>
        </View>
      ))}
      <Text style={[styles.status, live && styles.live]} numberOfLines={2}>
        {live ? '● ' : ''}
        {when}
      </Text>
    </Pressable>
  );
}

export default function App() {
  const { data, connected } = useMatches();
  const [sport, setSport] = useState<Sport>('cricket');
  const list = useMemo(() => sections(data[sport]), [data, sport]);

  return (
    <View style={styles.screen}>
      <StatusBar style="dark" />
      <View style={styles.header}>
        <Text style={styles.title}>Scoreline</Text>
        <Text style={[styles.conn, !connected && styles.live]}>{connected ? 'live' : 'reconnecting…'}</Text>
      </View>
      <View style={styles.tabs}>
        {(['cricket', 'football'] as const).map((s) => (
          <Pressable
            key={s}
            onPress={() => setSport(s)}
            style={[styles.tab, sport === s && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: sport === s }}
          >
            <Text style={[styles.tabText, sport === s && styles.tabTextOn]}>
              {s === 'cricket' ? 'Cricket' : 'Football'}
            </Text>
          </Pressable>
        ))}
      </View>
      <SectionList
        sections={list}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => <MatchRow m={item} />}
        renderSectionHeader={({ section }) => <Text style={styles.section}>{section.title}</Text>}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ paddingBottom: 24 }}
        ListEmptyComponent={
          <Text style={styles.empty}>{connected ? 'No matches right now.' : `Can't reach ${SERVER_URL}`}</Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#f4f4f5', paddingTop: Constants.statusBarHeight },
  header: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', padding: 16 },
  title: { fontSize: 24, fontWeight: '700' },
  conn: { fontSize: 12, color: '#16a34a' },
  tabs: { flexDirection: 'row', marginHorizontal: 16, backgroundColor: '#e4e4e7', borderRadius: 10, padding: 3 },
  tab: { flex: 1, paddingVertical: 8, borderRadius: 8, alignItems: 'center' },
  tabOn: { backgroundColor: '#fff' },
  tabText: { fontSize: 15, color: '#52525b' },
  tabTextOn: { color: '#18181b', fontWeight: '600' },
  section: { fontSize: 13, fontWeight: '700', color: '#71717a', marginTop: 20, marginBottom: 8, marginHorizontal: 16, textTransform: 'uppercase' },
  card: { backgroundColor: '#fff', marginHorizontal: 16, marginBottom: 8, borderRadius: 12, padding: 12, gap: 6 },
  league: { fontSize: 12, color: '#71717a' },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  logo: { width: 20, height: 20 },
  team: { flex: 1, fontSize: 15 },
  score: { fontSize: 15, fontVariant: ['tabular-nums'] },
  bold: { fontWeight: '700' },
  status: { fontSize: 12, color: '#52525b' },
  live: { color: '#dc2626' },
  empty: { textAlign: 'center', marginTop: 48, color: '#71717a', paddingHorizontal: 24 },
});
