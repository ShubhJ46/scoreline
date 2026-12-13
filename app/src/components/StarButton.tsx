import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, font } from '../theme';

type Props = { name: string; starred: boolean; onToggle: (name: string) => void };

/** Stars or unstars a team or league. Its own press target, so it doesn't open the scorecard. */
export function StarButton({ name, starred, onToggle }: Props) {
  return (
    <Pressable
      onPress={() => onToggle(name)}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityState={{ selected: starred }}
      accessibilityLabel={starred ? `Unstar ${name}` : `Star ${name}`}
    >
      <Text style={[styles.star, starred && styles.starred]}>{starred ? '★' : '☆'}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  star: { fontSize: font.body, color: colors.textMuted },
  starred: { color: colors.favourite },
});
