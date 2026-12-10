import { StyleSheet, View } from "react-native";
import { Icon, Surface, Text } from "react-native-paper";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { restartApp, updatesOn, useAppUpdates } from "../lib/appUpdates";
import { colors, ownerColors as c, radius } from "./theme";
import { Button, Tap } from "./ui";

/**
 * "New version ready · Restart" floating at the top of every screen once a
 * phone has downloaded a new version that didn't start by itself (it landed
 * while someone was using the app: a half-filled form stays until they tap,
 * come back after a while, or next open the app; `useBackgroundUpdates`).
 */
export function UpdateBanner() {
  const { ready } = useAppUpdates();
  const insets = useSafeAreaInsets();
  if (!ready) return null;
  return (
    <View
      pointerEvents="box-none"
      style={[styles.float, { top: insets.top + 8 }]}
    >
      <Surface elevation={3} style={styles.pill}>
        <View style={styles.pillClip}>
          <Tap
            accessibilityRole="button"
            accessibilityLabel="New version ready. Restart"
            testID="update-restart"
            onPress={() => void restartApp()}
            style={styles.pillTap}
          >
            <View style={styles.pillRow}>
              <Icon source="refresh" size={18} color={colors.onPrimary} />
              <Text style={styles.pillText}>
                New version ready · Restart / नया संस्करण
              </Text>
            </View>
          </Tap>
        </View>
      </Surface>
    </View>
  );
}

/** More → App version: which version this phone runs, and "Check for updates". */
export function AppVersion() {
  const u = useAppUpdates();
  return (
    <View style={styles.version} testID="app-version">
      <Text style={styles.versionTitle}>App version</Text>
      <Text style={styles.versionLine} selectable>
        {u.line}
      </Text>
      {u.ready ? (
        <Button
          label="Restart to update"
          icon="refresh"
          onPress={() => void restartApp()}
        />
      ) : null}
      {!u.ready && updatesOn() ? (
        <>
          <Button
            label="Check for updates"
            icon="refresh"
            variant="secondary"
            busy={u.checking}
            onPress={() => void u.check()}
          />
          {u.latest && !u.checking ? (
            <Text style={styles.versionLine}>This is the newest version.</Text>
          ) : null}
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  float: { position: "absolute", left: 0, right: 0, alignItems: "center" },
  pill: { borderRadius: radius.lg, backgroundColor: colors.primary },
  pillClip: { borderRadius: radius.lg, overflow: "hidden" },
  pillTap: {
    paddingHorizontal: 16,
    paddingVertical: 12,
    minHeight: 44,
    justifyContent: "center",
  },
  pillRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  pillText: { color: colors.onPrimary, fontWeight: "700" },
  version: { gap: 6 },
  versionTitle: {
    fontSize: 13,
    fontWeight: "700",
    color: c.muted,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  versionLine: { fontSize: 13, color: c.muted },
});
