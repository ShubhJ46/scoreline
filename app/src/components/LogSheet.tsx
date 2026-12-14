import { useSyncExternalStore } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import Constants from 'expo-constants';
import { clearLog, getLog, subscribeLog } from '../lib/log';
import { font, space, themed } from '../theme';

const stamp = (at: number) =>
  new Date(at).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** The connection log, newest first. */
export function LogSheet({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const styles = useStyles();
  const entries = useSyncExternalStore(subscribeLog, getLog);
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheet}>
        <View style={styles.bar}>
          <Text style={styles.title}>Connection log</Text>
          <Pressable onPress={clearLog} hitSlop={8} accessibilityRole="button">
            <Text style={styles.action}>Clear</Text>
          </Pressable>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button">
            <Text style={styles.action}>Close</Text>
          </Pressable>
        </View>
        <FlatList
          data={entries}
          keyExtractor={(e, i) => `${e.at}-${i}`}
          renderItem={({ item }) => (
            <Text style={styles.line} selectable>
              <Text style={styles.time}>{stamp(item.at)} </Text>
              {item.msg}
            </Text>
          )}
          ListEmptyComponent={<Text style={styles.time}>Nothing logged yet.</Text>}
        />
      </View>
    </Modal>
  );
}

const useStyles = themed((colors) =>
  StyleSheet.create({
    sheet: { flex: 1, backgroundColor: colors.background, padding: space.lg, paddingTop: Constants.statusBarHeight + space.lg },
    bar: { flexDirection: 'row', alignItems: 'center', gap: space.lg, marginBottom: space.md },
    title: { flex: 1, fontSize: font.body, fontWeight: '700', color: colors.text },
    action: { fontSize: font.body, color: colors.accent },
    line: { fontSize: font.small, color: colors.text, marginBottom: space.xs, fontFamily: 'monospace' },
    time: { color: colors.textMuted },
  }),
);
