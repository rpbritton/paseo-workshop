import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { useRpc, useSettings, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import { syncNowRpc } from "../shared/rpc";
import { settingsDefinition } from "../shared/settings";
import { WorkshopList } from "./workshops";

export function WorkshopSettings({ theme, layout }: PluginSurfaceProps) {
  const settings = useSettings(settingsDefinition);
  const refresh = useRpc(syncNowRpc);
  const [seconds, setSeconds] = useState("15");
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [success, setSuccess] = useState(false);

  const configured = settings.status === "ready" ? settings.values.pollSeconds : null;
  useEffect(() => {
    if (configured !== null) setSeconds(String(configured));
  }, [configured]);

  const styles = useMemo(() => {
    const pad = layout.compact ? 16 : 24;
    return {
      root: { flex: 1, padding: pad, gap: layout.compact ? 12 : 16, backgroundColor: theme.colors.surface0 },
      intro: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.base ?? 14 },
      label: { color: theme.colors.foreground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600" as const },
      input: {
        height: 40,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        paddingHorizontal: 10,
        color: theme.colors.foreground,
        backgroundColor: theme.colors.surface1,
        fontSize: theme.fontSize?.base ?? 14,
      },
      hint: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 },
      row: { flexDirection: "row" as const, gap: 12, flexWrap: "wrap" as const },
      button: {
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 8,
        backgroundColor: theme.colors.accent,
        opacity: busy ? 0.6 : 1,
      },
      secondaryButton: {
        paddingVertical: 10,
        paddingHorizontal: 14,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        opacity: busy ? 0.6 : 1,
      },
      buttonText: { color: theme.colors.accentForeground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600" as const },
      secondaryText: { color: theme.colors.foreground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600" as const },
      message: {
        color: success ? theme.colors.statusSuccess : theme.colors.statusDanger,
        fontSize: theme.fontSize?.base ?? 14,
      },
    };
  }, [theme, layout.compact, busy, success]);

  async function save() {
    if (settings.status !== "ready") return;
    const value = Number(seconds);
    if (!Number.isInteger(value) || value < 5 || value > 3600) {
      setSuccess(false);
      setMessage("Poll interval must be a whole number from 5 to 3600 seconds.");
      return;
    }
    setBusy(true);
    setMessage(null);
    const saved = await settings.save({ ...settings.values, pollSeconds: value }, settings.revision);
    setBusy(false);
    setSuccess(saved);
    setMessage(saved ? "Saved." : settings.saveError ?? "Could not save these settings.");
  }

  async function refreshNow() {
    setBusy(true);
    setSuccess(true);
    setMessage("Refreshing…");
    try {
      const result = await refresh({});
      setSuccess(result.ok);
      setMessage(result.message);
    } catch (error) {
      setSuccess(false);
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.root}>
      <Text style={styles.intro}>
        Automatically registers running Workshop workshops on this daemon as SSH hosts. Changes
        apply to this daemon only.
      </Text>

      <WorkshopList theme={theme} layout={layout} />

      <Text style={styles.label}>Poll interval (seconds)</Text>
      <TextInput
        accessibilityLabel="Poll interval in seconds"
        keyboardType="number-pad"
        value={seconds}
        onChangeText={setSeconds}
        style={styles.input}
      />
      <Text style={styles.hint}>How often to check workshop status. 5–3600 seconds.</Text>

      {settings.status === "invalid" ? <Text style={styles.message}>{settings.error}</Text> : null}
      {settings.status === "error" ? <Text style={styles.message}>{settings.error}</Text> : null}

      <View style={styles.row}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy || settings.status !== "ready" }}
          disabled={busy || settings.status !== "ready"}
          onPress={save}
          style={styles.button}
        >
          <Text style={styles.buttonText}>Save</Text>
        </Pressable>

        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
          disabled={busy}
          onPress={refreshNow}
          style={styles.secondaryButton}
        >
          <Text style={styles.secondaryText}>Refresh now</Text>
        </Pressable>
      </View>

      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  );
}
