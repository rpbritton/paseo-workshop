import { useEffect, useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRpc, type PluginSurfaceProps } from "@getpaseo/plugin/client";
import {
  listWorkshopsRpc,
  setHostAutoRpc,
  setHostEnabledRpc,
  workshopActionRpc,
  type WorkshopView,
} from "../shared/rpc";

type Props = Pick<PluginSurfaceProps, "theme" | "layout">;

export function WorkshopList({ theme, layout }: Props) {
  const list = useRpc(listWorkshopsRpc);
  const action = useRpc(workshopActionRpc);
  const setHost = useRpc(setHostEnabledRpc);
  const setAuto = useRpc(setHostAutoRpc);
  const [workshops, setWorkshops] = useState<WorkshopView[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [success, setSuccess] = useState(true);

  const styles = useMemo(() => {
    return {
      section: { gap: 8 },
      heading: { color: theme.colors.foreground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600" as const },
      card: {
        gap: 6,
        padding: 10,
        borderWidth: 1,
        borderColor: theme.colors.border,
        borderRadius: 8,
        backgroundColor: theme.colors.surface1,
      },
      label: { color: theme.colors.foreground, fontSize: theme.fontSize?.base ?? 14, fontWeight: "600" as const },
      hint: { color: theme.colors.foregroundMuted, fontSize: theme.fontSize?.sm ?? 12 },
      row: { flexDirection: "row" as const, gap: 8, flexWrap: "wrap" as const },
      button: {
        paddingVertical: 8,
        paddingHorizontal: 10,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
      },
      text: { color: theme.colors.foreground, fontSize: theme.fontSize?.sm ?? 12, fontWeight: "600" as const },
      message: {
        color: success ? theme.colors.statusSuccess : theme.colors.statusDanger,
        fontSize: theme.fontSize?.sm ?? 12,
      },
    };
  }, [theme, layout.compact, success]);

  async function load() {
    try {
      const result = await list({});
      setWorkshops(result.workshops);
    } catch (error) {
      setSuccess(false);
      setMessage(error instanceof Error ? error.message : String(error));
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function run(key: string, operation: () => Promise<{ ok: boolean; message: string }>) {
    setBusy(key);
    setMessage(null);
    try {
      const result = await operation();
      setSuccess(result.ok);
      setMessage(result.message);
      await load();
    } catch (error) {
      setSuccess(false);
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
    }
  }

  function button(label: string, key: string, onPress: () => void) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: busy !== null }}
        disabled={busy !== null}
        onPress={onPress}
        style={styles.button}
      >
        <Text style={styles.text}>{busy === key ? "Working…" : label}</Text>
      </Pressable>
    );
  }

  if (workshops.length === 0) {
    return (
      <View style={styles.section}>
        <Text style={styles.heading}>Workshops</Text>
        <Text style={styles.hint}>No Paseo workshops found.</Text>
        <View style={styles.row}>{button("Reload", "reload", () => void load())}</View>
        {message ? <Text style={styles.message}>{message}</Text> : null}
      </View>
    );
  }

  return (
    <View style={styles.section}>
      <Text style={styles.heading}>Workshops</Text>
      <View style={styles.row}>{button("Reload", "reload", () => void load())}</View>
      {workshops.map((workshop) => {
        const running = workshop.status === "ready" || workshop.status === "waiting";
        const key = `${workshop.project}\u0000${workshop.name}`;
        const host = workshop.host;
        return (
          <View key={key} style={styles.card}>
            <Text style={styles.label}>{workshop.label}</Text>
            <Text style={styles.hint}>
              Workshop: {workshop.status}
              {host
                ? ` · Host: ${host.enabled ? host.status : host.disabledBy === "user" ? "disabled manually" : "disabled"}`
                : " · Host: not registered"}
            </Text>
            <View style={styles.row}>
              {button(running ? "Stop workshop" : "Start workshop", `${key}:workshop`, () =>
                run(`${key}:workshop`, () =>
                  action({
                    project: workshop.project,
                    name: workshop.name,
                    action: running ? "stop" : "start",
                  }),
                ),
              )}
              {host
                ? button(host.enabled ? "Disable host" : "Enable host", `${key}:host`, () =>
                    run(`${key}:host`, () =>
                      setHost({ registrationId: host.registrationId, enabled: !host.enabled }),
                    ),
                  )
                : null}
              {host?.mode
                ? button("Auto", `${key}:auto`, () =>
                    run(`${key}:auto`, () =>
                      setAuto({ registrationId: host.registrationId }),
                    ),
                  )
                : null}
            </View>
          </View>
        );
      })}
      {message ? <Text style={styles.message}>{message}</Text> : null}
    </View>
  );
}
