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

function fakeCli(): WorkshopCli {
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
    listProject: async () => [],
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
      cli: fakeCli(),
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

function healthyHost(overrides: Partial<HostRecord> = {}): HostRecord {
  return host({
    status: "online",
    error: null,
    ...overrides,
    metadata: {
      ...host().metadata,
      ...(overrides.metadata ?? {}),
    },
  });
}

function actionMocks(initial: HostRecord = healthyHost()) {
  const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
  const enabled: Array<{ id: string; enabled: boolean }> = [];
  const calls: string[] = [];
  const hosts = {
    list: async () => [initial],
    update: async (id: string, patch: Record<string, unknown>) => {
      updates.push({ id, patch });
      const next = { ...initial, ...(patch as Partial<HostRecord>) };
      const setMetadata = patch.setMetadata as Record<string, string> | undefined;
      const removeMetadata = patch.removeMetadata as string[] | undefined;
      if (setMetadata) next.metadata = { ...next.metadata, ...setMetadata };
      if (removeMetadata) {
        next.metadata = { ...next.metadata };
        for (const key of removeMetadata) delete next.metadata[key];
      }
      initial = next;
    },
    setEnabled: async (id: string, value: boolean) => {
      enabled.push({ id, enabled: value });
      initial = { ...initial, enabled: value };
    },
  };
  const cli = {
    ...fakeCli(),
    start: async () => { calls.push("start"); },
    stop: async () => { calls.push("stop"); },
  } as unknown as WorkshopCli;
  return { hosts, cli, updates, enabled, calls };
}

describe("WorkshopRuntime workshop controls", () => {
  it("lists managed workshops with their host registration", async () => {
    const { hosts, cli } = actionMocks();
    const runtime = new WorkshopRuntime({ cli, hosts: hosts as never });

    await expect(runtime.listWorkshops()).resolves.toEqual([
      {
        name: "dev",
        project: "/home/me/app",
        label: "app/dev",
        status: "ready",
        hostname: "dev.app.wp",
        host: {
          registrationId: "reg-1",
          enabled: true,
          status: "online",
          disabledBy: undefined,
          mode: undefined,
        },
      },
    ]);
  });

  it("starts a workshop through the CLI and resyncs", async () => {
    const { hosts, cli, calls } = actionMocks();
    const runtime = new WorkshopRuntime({ cli, hosts: hosts as never });

    await runtime.runWorkshopAction("/home/me/app", "dev", "start");

    expect(calls).toEqual(["start"]);
  });

  it("marks a host as user-disabled so sync does not re-enable it", async () => {
    const hostRecord = healthyHost({ enabled: true });
    const { hosts, cli, updates, enabled } = actionMocks(hostRecord);
    const runtime = new WorkshopRuntime({ cli, hosts: hosts as never });

    await runtime.setHostEnabled("reg-1", false);

    expect(updates).toContainEqual({
      id: "reg-1",
      patch: {
        setMetadata: { "host-mode": "disabled", "disabled-by": "user" },
      },
    });
    expect(enabled).toEqual([{ id: "reg-1", enabled: false }]);
  });
});

describe("WorkshopRuntime ownership boundary", () => {
  it("ignores and refuses to change hosts not created by the plugin", async () => {
    const foreign = healthyHost({
      metadata: { "managed-by": "someone-else" },
    });
    const hosts = {
      list: async () => [foreign],
      update: async () => {
        throw new Error("must not update foreign host");
      },
      setEnabled: async () => {
        throw new Error("must not toggle foreign host");
      },
    };
    const runtime = new WorkshopRuntime({
      cli: fakeCli(),
      hosts: hosts as never,
    });

    await expect(runtime.listWorkshops()).resolves.toEqual([]);
    await expect(runtime.setHostEnabled("reg-1", false)).rejects.toThrow(
      /not managed by paseo-workshop/,
    );
    await expect(runtime.setHostAuto("reg-1")).rejects.toThrow(
      /not managed by paseo-workshop/,
    );
  });
});

describe("WorkshopRuntime host auto mode", () => {
  it("removes a manual host override and lets sync manage the host again", async () => {
    const hostRecord = healthyHost({
      metadata: {
        "host-mode": "disabled",
        "disabled-by": "user",
      },
    });
    const { hosts, cli, updates } = actionMocks(hostRecord);
    const runtime = new WorkshopRuntime({ cli, hosts: hosts as never });

    await runtime.setHostAuto("reg-1");

    expect(updates).toContainEqual({
      id: "reg-1",
      patch: { removeMetadata: ["host-mode", "disabled-by"] },
    });
  });
});

describe("WorkshopRuntime removal of Off workshops", () => {
  it("marks a removed workshop missing even when its definition remains", async () => {
    const hostRecord = healthyHost({
      metadata: {
        "workshop-hostname": "dev.app.wp",
      },
    });
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const hosts = {
      list: async () => [hostRecord],
      update: async (id: string, patch: Record<string, unknown>) => {
        updates.push({ id, patch });
        if (patch.enabled === false) hostRecord.enabled = false;
      },
    };
    const cli = {
      ...fakeCli(),
      listGlobal: async () => [],
      info: async () => ({
        name: "dev",
        project: "/home/me/app",
        hostname: "dev.app.wp",
        status: "stopped",
        sdks: { paseo: {} },
      }),
      listProject: async () => [
        { project: "/home/me/app", name: "dev", status: "off", notes: "-" },
      ],
    } as unknown as WorkshopCli;
    const runtime = new WorkshopRuntime({ cli, hosts: hosts as never });

    await runtime.syncNow();

    expect(updates).toContainEqual({
      id: "reg-1",
      patch: expect.objectContaining({
        enabled: false,
        setMetadata: expect.objectContaining({
          "workshop-state": "missing",
          "disabled-by": "plugin",
        }),
      }),
    });
  });
});

describe("WorkshopRuntime not-launched removal", () => {
  it("treats a definition-only workshop error as missing", async () => {
    const hostRecord = healthyHost();
    const updates: Array<{ id: string; patch: Record<string, unknown> }> = [];
    const hosts = {
      list: async () => [hostRecord],
      update: async (id: string, patch: Record<string, unknown>) => {
        updates.push({ id, patch });
      },
    };
    const cli = {
      ...fakeCli(),
      listGlobal: async () => [],
      listProject: async () => [],
      info: async () => {
        throw new Error("Command failed: workshop info dev\nerror: workshop not launched");
      },
    } as unknown as WorkshopCli;
    const runtime = new WorkshopRuntime({ cli, hosts: hosts as never });

    await runtime.syncNow();

    expect(updates).toContainEqual({
      id: "reg-1",
      patch: expect.objectContaining({
        enabled: false,
        setMetadata: expect.objectContaining({ "workshop-state": "missing" }),
      }),
    });
  });
});
