import { useCallback, useMemo, useState } from 'react';
import { SectionList, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { MatchCard } from '../components/MatchCard';
import { ShowMoreButton } from '../components/ShowMoreButton';
import { SportTabs } from '../components/SportTabs';
import { SERVER_URL } from '../config';
import { useFavourites } from '../hooks/useFavourites';
import { useMatches } from '../hooks/useMatches';
import { buildSections, PAGE_SIZE, type MatchSection } from '../lib/sections';
import { colors, font, space } from '../theme';
import type { MatchState, Sport } from '../types';

type SectionKey = `${Sport}:${MatchState}`;

/** The app's only screen: a sport switcher over Live / Upcoming / Results lists. */
export function ScoresScreen() {
  const { matches, connected } = useMatches();
  const { favourites, toggle: toggleFavourite } = useFavourites();
  const [sport, setSport] = useState<Sport>('cricket');
  // Remembered per sport, so switching tabs and back keeps what you expanded.
  const [expanded, setExpanded] = useState<ReadonlySet<SectionKey>>(new Set());

  const sections = useMemo(
    () => buildSections(matches[sport], (state) => expanded.has(`${sport}:${state}`), favourites),
    [matches, sport, expanded, favourites],
  );

  const toggle = useCallback(
    (state: MatchState) =>
      setExpanded((prev) => {
        const next = new Set(prev);
        const key: SectionKey = `${sport}:${state}`;
        if (!next.delete(key)) next.add(key);
        return next;
      }),
    [sport],
  );

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          Scoreline
        </Text>
        <Text style={[styles.connection, !connected && styles.disconnected]}>
          {connected ? 'live' : 'reconnecting…'}
        </Text>
      </View>
      <SportTabs selected={sport} onSelect={setSport} />
      <SectionList<MatchSection['data'][number], MatchSection>
        sections={sections}
        keyExtractor={(m) => m.id}
        renderItem={({ item }) => (
          <MatchCard match={item} favourites={favourites} onToggleFavourite={toggleFavourite} />
        )}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        renderSectionFooter={({ section }) =>
          section.total > PAGE_SIZE ? (
            <ShowMoreButton expanded={section.expanded} total={section.total} onPress={() => toggle(section.state)} />
          ) : null
        }
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.empty}>{connected ? 'No matches right now.' : `Can't reach ${SERVER_URL}`}</Text>
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, paddingTop: Constants.statusBarHeight },
  header: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    padding: space.lg,
  },
  title: { fontSize: font.title, fontWeight: '700', color: colors.text },
  connection: { fontSize: font.small, color: colors.connected },
  disconnected: { color: colors.live },
  sectionTitle: {
    fontSize: font.label,
    fontWeight: '700',
    color: colors.textMuted,
    textTransform: 'uppercase',
    marginTop: space.xl,
    marginBottom: space.sm,
    marginHorizontal: space.lg,
  },
  listContent: { paddingBottom: space.xl },
  empty: { textAlign: 'center', marginTop: 48, color: colors.textMuted, paddingHorizontal: space.xl },
});
