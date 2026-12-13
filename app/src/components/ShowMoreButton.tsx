import { Pressable, StyleSheet, Text } from 'react-native';
import { colors, font, radius, space } from '../theme';

type Props = { expanded: boolean; total: number; onPress: () => void };

/** Section footer that expands a section to all its matches, or collapses it back. */
export function ShowMoreButton({ expanded, total, onPress }: Props) {
  return (
    <Pressable
      onPress={onPress}
      style={styles.button}
      android_ripple={{ color: colors.ripple }}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
    >
      <Text style={styles.label}>{expanded ? 'Show less' : `Show all ${total}`}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    marginHorizontal: space.lg,
    paddingVertical: space.md,
    alignItems: 'center',
    borderRadius: radius.md,
    overflow: 'hidden',
  },
  label: { fontSize: font.label, fontWeight: '600', color: colors.accent },
});
