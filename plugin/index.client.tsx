import type { PluginClientContext } from "@getpaseo/plugin/client";
import { WorkshopSettings } from "./client/settings";

export default function contribute(client: PluginClientContext) {
  client.addSettingsScreen({
    id: "settings",
    title: "Paseo Workshop",
    icon: "Server",
    Component: WorkshopSettings,
  });
  return () => {};
}
