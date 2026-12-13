import { describe, expect, it } from "vitest";
import { WorkshopRuntime } from "../server/runtime";
import type { HostRecord } from "../server/hosts";
import type { WorkshopCli } from "../server/workshop";

function host(overrides: Partial<HostRecord> = {}): HostRecord {
  return {
    registrationId: "reg-1",
    serverId: "old-server-id",
    label: "app/dev",
    metadata: {
      "managed-by": "paseo-workshop",
      "workshop-project": "/home/me/app",
      "workshop-name": "dev",
      "workshop-hostname": "dev.app.wp",
      "workshop-state": "ready",
    },
    enabled: true,
    status: "error",
    source: { id: "plugin", key: "paseo-workshop" },
    error: { code: "server_id_mismatch", message: "Daemon identity changed" },
    ...overrides,
  };
}

function cli(): WorkshopCli {
  return {
    listGlobal: async () => [
      { project: "/home/me/app", name: "dev", status: "ready", notes: "-" },
    ],
    info: async () => ({
      name: "dev",
      project: "/home/me/app",
      hostname: "dev.app.wp",
      status: "ready",
      sdks: { paseo: {} },
    }),
    projectExists: () => true,
  } as unknown as WorkshopCli;
}

describe("WorkshopRuntime identity recovery", () => {
  it("replaces the identity after a refresh changes the daemon server id", async () => {
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const hosts = {
      list: async () => [host()],
      update: async (id: string, patch: Record<string, unknown>) => {
        updates.push({ id, patch });
      },
    };
    const runtime = new WorkshopRuntime({
      cli: cli(),
      hosts: hosts as never,
    });

    await runtime.syncNow();

    expect(updates).toEqual([
      {
        id: "reg-1",
        patch: {
          connection: "ssh://workshop@dev.app.wp?daemonPort=6767",
          replaceIdentity: true,
        },
      },
    ]);
  });
});
