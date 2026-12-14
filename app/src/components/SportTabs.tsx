import { Pressable, StyleSheet, Text, View } from 'react-native';
import { font, radius, space, themed } from '../theme';
import type { Sport } from '../types';

const LABELS: Record<Sport, string> = { cricket: 'Cricket', football: 'Football' };

type Props = { selected: Sport; onSelect: (sport: Sport) => void };

/** Segmented control for switching sports. */
export function SportTabs({ selected, onSelect }: Props) {
  const styles = useStyles();
  return (
    <View style={styles.bar} accessibilityRole="tablist">
      {(Object.keys(LABELS) as Sport[]).map((sport) => {
        const on = sport === selected;
        return (
          <Pressable
            key={sport}
            onPress={() => onSelect(sport)}
            style={[styles.tab, on && styles.tabOn]}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
          >
            <Text style={[styles.label, on && styles.labelOn]}>{LABELS[sport]}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    bar: {
      flexDirection: 'row',
      marginHorizontal: space.lg,
      backgroundColor: colors.surfaceMuted,
      borderRadius: radius.md,
      padding: 3,
    },
    tab: { flex: 1, paddingVertical: space.sm, borderRadius: radius.sm, alignItems: 'center' },
    tabOn: { backgroundColor: colors.surfaceRaised },
    label: { fontSize: font.body, color: colors.textSecondary },
    labelOn: { color: colors.text, fontWeight: '600' },
  }),
);
