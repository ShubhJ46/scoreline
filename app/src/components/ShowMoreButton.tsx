import { Pressable, StyleSheet, Text } from 'react-native';
import { font, radius, space, themed } from '../theme';

type Props = { expanded: boolean; total: number; onPress: () => void };

/** Section footer that expands a section to all its matches, or collapses it back. */
export function ShowMoreButton({ expanded, total, onPress }: Props) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      style={styles.button}
      android_ripple={styles.ripple}
      accessibilityRole="button"
      accessibilityState={{ expanded }}
    >
      <Text style={styles.label}>{expanded ? 'Show less' : `Show all ${total}`}</Text>
    </Pressable>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    button: {
      marginHorizontal: space.lg,
      paddingVertical: space.md,
      alignItems: 'center',
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    ripple: { color: colors.ripple },
    label: { fontSize: font.label, fontWeight: '600', color: colors.accent },
  }),
);
