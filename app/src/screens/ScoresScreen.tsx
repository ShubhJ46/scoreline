import { useCallback, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import Constants from 'expo-constants';
import { MatchCard } from '../components/MatchCard';
import { ShowMoreButton } from '../components/ShowMoreButton';
import { SportTabs } from '../components/SportTabs';
import { SERVER_URL } from '../config';
import { useFavourites } from '../hooks/useFavourites';
import { useMatches } from '../hooks/useMatches';
import { searchRank } from '../lib/search';
import { buildSections, PAGE_SIZE, type MatchSection } from '../lib/sections';
import { colors, font, radius, space } from '../theme';
import type { Match, MatchState, Sport } from '../types';

type SectionKey = `${Sport}:${MatchState}`;

/** The app's only screen: a sport switcher over Live / Upcoming / Results lists. */
export function ScoresScreen() {
  const { matches, connected } = useMatches();
  const { favourites, toggle: toggleFavourite } = useFavourites();
  const [sport, setSport] = useState<Sport>('cricket');
  // Remembered per sport, so switching tabs and back keeps what you expanded.
  const [expanded, setExpanded] = useState<ReadonlySet<SectionKey>>(new Set());
  const [query, setQuery] = useState('');
  const q = query.trim();
  const searching = q !== '';

  // A search looks across both sports and shows every result, so a team is found whichever tab is open.
  const sections = useMemo(() => {
    if (!q) return buildSections(matches[sport], (state) => expanded.has(`${sport}:${state}`), { favourites });
    const rank = new Map<Match, number>();
    for (const m of Object.values(matches).flat()) {
      const r = searchRank(m, q);
      if (r !== undefined) rank.set(m, r);
    }
    return buildSections([...rank.keys()], () => false, {
      favourites,
      relevance: (m) => rank.get(m) ?? 0,
      pageSize: Infinity,
    });
  }, [matches, sport, expanded, favourites, q]);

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
      <View style={styles.search}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search teams or leagues"
          placeholderTextColor={colors.textMuted}
          autoCorrect={false}
          returnKeyType="search"
          accessibilityLabel="Search teams or leagues"
        />
        {query ? (
          <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityRole="button" accessibilityLabel="Clear search">
            <Text style={styles.clear}>✕</Text>
          </Pressable>
        ) : null}
      </View>
      {searching ? null : <SportTabs selected={sport} onSelect={setSport} />}
      <SectionList<MatchSection['data'][number], MatchSection>
        sections={sections}
        keyExtractor={(m) => m.id}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => (
          <MatchCard match={item} favourites={favourites} onToggleFavourite={toggleFavourite} />
        )}
        renderSectionHeader={({ section }) => (
          <Text style={styles.sectionTitle} accessibilityRole="header">
            {section.title}
          </Text>
        )}
        renderSectionFooter={({ section }) =>
          // Only a paged section gets the button; search results aren't paged.
          section.total > PAGE_SIZE && (section.expanded || section.data.length < section.total) ? (
            <ShowMoreButton expanded={section.expanded} total={section.total} onPress={() => toggle(section.state)} />
          ) : null
        }
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {!connected ? `Can't reach ${SERVER_URL}` : searching ? `Nothing matches "${q}".` : 'No matches right now.'}
          </Text>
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
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    paddingHorizontal: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
  },
  searchInput: { flex: 1, paddingVertical: space.sm, fontSize: font.body, color: colors.text },
  clear: { fontSize: font.body, color: colors.textMuted },
  listContent: { paddingBottom: space.xl },
  empty: { textAlign: 'center', marginTop: 48, color: colors.textMuted, paddingHorizontal: space.xl },
});
