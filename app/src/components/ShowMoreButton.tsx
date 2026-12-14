import { Pressable, StyleSheet, Text } from 'react-native';
import { font, radius, space, themed, useColors } from '../theme';

type Props = { expanded: boolean; total: number; onPress: () => void };

/** Section footer that expands a section to all its matches, or collapses it back. */
export function ShowMoreButton({ expanded, total, onPress }: Props) {
  const styles = useStyles();
  const colors = useColors();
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

const useStyles = themed((colors) =>
  StyleSheet.create({
    button: {
      marginHorizontal: space.lg,
      paddingVertical: space.md,
      alignItems: 'center',
      borderRadius: radius.md,
      overflow: 'hidden',
    },
    label: { fontSize: font.label, fontWeight: '600', color: colors.accent },
  }),
);
