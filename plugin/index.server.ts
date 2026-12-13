import type { PluginServerContext } from "@getpaseo/plugin/server";
import { WorkshopRuntime } from "./server/runtime";
import { syncNowRpc } from "./shared/rpc";
import { settingsDefinition } from "./shared/settings";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(settingsDefinition);
  const runtime = new WorkshopRuntime();

  server.handle(syncNowRpc, async () => {
    try {
      const result = await runtime.syncNow();
      return {
        ok: true,
        message: `Checked ${result.workshops} workshop(s); ${result.managed} managed host(s).`,
      };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });

  void runtime.start(settings).catch((error) => {
    console.error("[paseo-workshop] failed to start:", error);
  });
  return () => runtime.stop();
}
