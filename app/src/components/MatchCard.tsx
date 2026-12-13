import { memo } from 'react';
import { Image, Linking, Pressable, StyleSheet, Text, View } from 'react-native';
import { splitScore, statusLine } from '../lib/format';
import { colors, font, radius, space } from '../theme';
import type { Match, Team } from '../types';

/** One match: league, both teams with scores, and its status. Tapping opens the full scorecard. */
export const MatchCard = memo(function MatchCard({ match }: { match: Match }) {
  const live = match.state === 'in';
  const status = statusLine(match);
  const { link } = match;
  return (
    <Pressable
      style={styles.card}
      android_ripple={{ color: colors.ripple }}
      onPress={link ? () => Linking.openURL(link) : undefined}
      disabled={!link}
      accessibilityRole="link"
      accessibilityLabel={`${match.teams.map((t) => `${t.name} ${t.score}`).join(' versus ')}. ${status}`}
    >
      <Text style={styles.league} numberOfLines={1}>
        {match.league}
      </Text>
      {match.teams.map((team) => (
        <TeamRow key={team.name} team={team} />
      ))}
      <Text style={[styles.status, live && styles.live]} numberOfLines={2}>
        {live ? '● ' : ''}
        {status}
      </Text>
    </Pressable>
  );
});

function TeamRow({ team }: { team: Team }) {
  const [score, detail] = splitScore(team.score);
  return (
    <View style={styles.teamRow}>
      {team.logo ? <Image source={{ uri: team.logo }} style={styles.logo} /> : <View style={styles.logo} />}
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

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    marginHorizontal: space.lg,
    marginBottom: space.sm,
    borderRadius: radius.md,
    padding: space.md,
    gap: 6,
    overflow: 'hidden', // keeps the Android ripple inside the rounded corners
  },
  league: { fontSize: font.small, color: colors.textMuted },
  teamRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  logo: { width: 20, height: 20 },
  team: { flex: 1, fontSize: font.body, color: colors.text },
  scoreColumn: { alignItems: 'flex-end', maxWidth: '50%' },
  score: { fontSize: font.body, color: colors.text, fontVariant: ['tabular-nums'] },
  scoreDetail: { fontSize: font.caption, color: colors.textMuted, textAlign: 'right' },
  bold: { fontWeight: '700' },
  status: { fontSize: font.small, color: colors.textSecondary },
  live: { color: colors.live },
});
