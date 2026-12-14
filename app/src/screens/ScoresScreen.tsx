import { useCallback, useMemo, useState } from 'react';
import { Pressable, SectionList, StyleSheet, Text, TextInput, View } from 'react-native';
import Constants from 'expo-constants';
import { LogSheet } from '../components/LogSheet';
import { MatchCard } from '../components/MatchCard';
import { ShowMoreButton } from '../components/ShowMoreButton';
import { SportTabs } from '../components/SportTabs';
import { SERVER_URL } from '../config';
import { useFavourites } from '../hooks/useFavourites';
import { useMatches } from '../hooks/useMatches';
import { buildSections, PAGE_SIZE, searchSection, type MatchSection } from '../lib/sections';
import { font, radius, space, themed } from '../theme';
import type { MatchState, Sport } from '../types';

type SectionKey = `${Sport}:${MatchState}`;

/** The app's only screen: a sport switcher over Live / Upcoming / Results lists. */
export function ScoresScreen() {
  const styles = useStyles();
  const { matches, source } = useMatches();
  const { favourites, toggle: toggleFavourite } = useFavourites();
  const [sport, setSport] = useState<Sport>('cricket');
  // Remembered per sport, so switching tabs and back keeps what you expanded.
  const [expanded, setExpanded] = useState<ReadonlySet<SectionKey>>(new Set());
  const [query, setQuery] = useState('');
  const [showLog, setShowLog] = useState(false);
  const q = query.trim();
  const searching = q !== '';

  // A search looks across both sports, so a team is found whichever tab is open.
  const sections = useMemo(
    () =>
      q
        ? searchSection(Object.values(matches).flat(), q, favourites)
        : buildSections(matches[sport], (state) => expanded.has(`${sport}:${state}`), favourites),
    [matches, sport, expanded, favourites, q],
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
        <Pressable onPress={() => setShowLog(true)} hitSlop={8} accessibilityRole="button" accessibilityHint="Shows the connection log">
          <Text style={[styles.connection, !source && styles.disconnected]}>
            {source === 'server' ? 'live' : source === 'espn' ? 'live · direct from ESPN' : 'reconnecting…'}
          </Text>
        </Pressable>
      </View>
      <LogSheet visible={showLog} onClose={() => setShowLog(false)} />
      <View style={styles.search}>
        <TextInput
          style={styles.searchInput}
          value={query}
          onChangeText={setQuery}
          placeholder="Search teams or leagues"
          placeholderTextColor={styles.placeholder.color}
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
        renderSectionFooter={({ section: { state, total, expanded } }) =>
          state && total > PAGE_SIZE ? (
            <ShowMoreButton expanded={expanded} total={total} onPress={() => toggle(state)} />
          ) : null
        }
        stickySectionHeadersEnabled={false}
        contentContainerStyle={styles.listContent}
        ListEmptyComponent={
          <Text style={styles.empty}>
            {!source ? `Can't reach ${SERVER_URL} or ESPN` : searching ? `Nothing matches "${q}".` : 'No matches right now.'}
          </Text>
        }
      />
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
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
    placeholder: { color: colors.textMuted },
    clear: { fontSize: font.body, color: colors.textMuted },
    listContent: { paddingBottom: space.xl },
    empty: { textAlign: 'center', marginTop: 48, color: colors.textMuted, paddingHorizontal: space.xl },
  }),
);
