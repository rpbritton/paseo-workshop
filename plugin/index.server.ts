import type { PluginServerContext } from "@getpaseo/plugin/server";
import { WorkshopRuntime } from "./server/runtime";
import {
  listWorkshopsRpc,
  setHostAutoRpc,
  setHostEnabledRpc,
  syncNowRpc,
  workshopActionRpc,
} from "./shared/rpc";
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

  server.handle(listWorkshopsRpc, async () => {
    return { workshops: await runtime.listWorkshops() };
  });

  server.handle(workshopActionRpc, async ({ project, name, action }) => {
    try {
      await runtime.runWorkshopAction(project, name, action);
      return { ok: true, message: `${action === "start" ? "Started" : "Stopped"} ${name}.` };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(setHostAutoRpc, async ({ registrationId }) => {
    try {
      await runtime.setHostAuto(registrationId);
      return { ok: true, message: "Host returned to automatic management." };
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(setHostEnabledRpc, async ({ registrationId, enabled }) => {
    try {
      await runtime.setHostEnabled(registrationId, enabled);
      return {
        ok: true,
        message: `Host ${enabled ? "enabled" : "disabled"}.`,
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
