import { memo, useReducer } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import type { Favourites } from '../lib/favourites';
import { initials, splitScore, statusLine } from '../lib/format';
import { font, radius, space, themed } from '../theme';
import type { Match, Team } from '../types';
import { StarButton } from './StarButton';

type Props = { match: Match; favourites: Favourites; onToggleFavourite: (name: string) => void };

/**
 * One match: league, both teams with scores, and its status. Tapping opens the full scorecard; the stars
 * favourite a league or team.
 */
export const MatchCard = memo(function MatchCard({ match, favourites, onToggleFavourite }: Props) {
  const styles = useStyles();
  const live = match.state === 'in';
  const status = statusLine(match);
  const { link } = match;
  return (
    <Pressable
      style={styles.card}
      android_ripple={styles.ripple}
      onPress={link ? () => Linking.openURL(link) : undefined}
      disabled={!link}
      accessibilityRole="link"
      accessibilityLabel={`${match.teams.map((t) => `${t.name} ${t.score}`).join(' versus ')}. ${status}`}
    >
      <View style={styles.row}>
        <StarButton name={match.league} starred={favourites.has(match.league)} onToggle={onToggleFavourite} />
        <Text style={styles.league} numberOfLines={1}>
          {match.league}
        </Text>
      </View>
      {match.teams.map((team) => (
        <View key={team.name} style={styles.row}>
          <StarButton name={team.name} starred={favourites.has(team.name)} onToggle={onToggleFavourite} />
          <TeamRow team={team} />
        </View>
      ))}
      <Text style={[styles.status, live && styles.live]} numberOfLines={2}>
        {live ? '● ' : ''}
        {status}
      </Text>
    </Pressable>
  );
});

// ESPN sometimes links logos that don't exist (Sri Lankan clubs): remembered so they aren't fetched again.
// ponytail: never pruned; a handful of URLs a day.
const brokenLogos = new Set<string>();

function TeamRow({ team }: { team: Team }) {
  const styles = useStyles();
  const [, rerender] = useReducer((n: number) => n + 1, 0);
  const [score, detail] = splitScore(team.score);
  const logo = team.logo && !brokenLogos.has(team.logo) ? team.logo : '';
  return (
    <View style={[styles.row, styles.teamRow]}>
      <View style={[styles.logoSlot, logo ? styles.logoDisc : styles.noLogo]}>
        {logo ? (
          <Image
            source={{ uri: logo }}
            style={styles.logo}
            onError={() => {
              brokenLogos.add(logo);
              rerender();
            }}
          />
        ) : (
          <Text style={styles.initials}>{team.abbr || initials(team.name)}</Text>
        )}
      </View>
      <Text style={[styles.team, team.winner && styles.bold]} numberOfLines={1}>
        {team.name}
      </Text>
      <View style={styles.scoreColumn}>
        <Text style={[styles.score, team.winner && styles.bold]}>{score}</Text>
        {detail ? <Text style={styles.scoreDetail}>{detail}</Text> : null}
      </View>
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    ripple: { color: colors.ripple },
    card: {
      backgroundColor: colors.surface,
      marginHorizontal: space.lg,
      marginBottom: space.sm,
      borderRadius: radius.md,
      padding: space.md,
      gap: 6,
      overflow: 'hidden', // keeps the Android ripple inside the rounded corners
    },
    row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
    league: { flex: 1, fontSize: font.small, color: colors.textMuted },
    teamRow: { flex: 1 },
    logoSlot: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
    logoDisc: { backgroundColor: colors.logoBackdrop },
    noLogo: { backgroundColor: colors.surfaceMuted },
    initials: { fontSize: 8, fontWeight: '700', color: colors.textSecondary }, // up to 4 letters: "LEIR"
    logo: { width: 18, height: 18 }, // the server asks ESPN for 64 px logos: enough for 3x screens at this size
    team: { flex: 1, fontSize: font.body, color: colors.text },
    scoreColumn: { alignItems: 'flex-end', maxWidth: '50%' },
    score: { fontSize: font.body, color: colors.text, fontVariant: ['tabular-nums'] },
    scoreDetail: { fontSize: font.caption, color: colors.textMuted, textAlign: 'right' },
    bold: { fontWeight: '700' },
    status: { fontSize: font.small, color: colors.textSecondary },
    live: { color: colors.live },
  }),
);
