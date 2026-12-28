import type { PluginSettings } from "@getpaseo/plugin/server";
import { basename } from "node:path";
import { settingsDefinition } from "../shared/settings";
import { PaseoHosts, type HostPatch, type HostRecord } from "./hosts";
import { WorkshopCli, type WorkshopDetails } from "./workshop";
import type { WorkshopView } from "../shared/rpc";

const MANAGED_BY = "paseo-workshop";
const DEFAULT_INTERVAL_MS = 15_000;
const DEFAULT_REMOVE_AFTER_MS = 10 * 60_000;
const DEFAULT_DAEMON_PORT = 6767;

export interface SyncResult {
  workshops: number;
  managed: number;
}

interface DesiredHost {
  key: string;
  project: string;
  name: string;
  label: string;
  hostname?: string;
  enabled: boolean;
  state: string;
}

function hasPaseo(info: WorkshopDetails): boolean {
  return Object.prototype.hasOwnProperty.call(info.sdks, "paseo");
}

function isIdentityError(error: unknown): boolean {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === "server_id_mismatch") return true;
  const message = error instanceof Error ? error.message : String(error);
  return /server.?id|identity/i.test(message) && /mismatch|different/i.test(message);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export class WorkshopRuntime {
  private readonly cli: WorkshopCli;
  private readonly hosts: PaseoHosts;
  private readonly removeAfterMs: number;
  private readonly daemonPort: number;
  private intervalMs: number;
  private timer?: NodeJS.Timeout;
  private stopped = false;
  private running?: Promise<SyncResult>;
  private settings?: PluginSettings<typeof settingsDefinition.schema>;
  private unsubscribeSettings?: () => void;

  constructor(options: {
    cli?: WorkshopCli;
    hosts?: PaseoHosts;
    intervalMs?: number;
    removeAfterMs?: number;
    daemonPort?: number;
  } = {}) {
    this.cli = options.cli ?? new WorkshopCli();
    this.hosts = options.hosts ?? new PaseoHosts();
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.removeAfterMs = options.removeAfterMs ?? DEFAULT_REMOVE_AFTER_MS;
    this.daemonPort = options.daemonPort ?? DEFAULT_DAEMON_PORT;
  }

  async start(settings?: PluginSettings<typeof settingsDefinition.schema>): Promise<void> {
    if (this.stopped) return;
    this.settings = settings;
    this.intervalMs = await this.configuredInterval();
    await this.sync().catch((error) => this.log(`initial sync failed: ${messageOf(error)}`));
    if (this.stopped) return;
    this.startTimer();
    if (settings) {
      this.unsubscribeSettings = settings.subscribe(() => {
        void this.applySettings().catch((error) => this.log(`settings update failed: ${messageOf(error)}`));
      });
    }
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.unsubscribeSettings?.();
    this.unsubscribeSettings = undefined;
    clearInterval(this.timer);
  }

  async syncNow(): Promise<SyncResult> {
    return this.sync();
  }

  async listWorkshops(): Promise<WorkshopView[]> {
    const [rows, hosts] = await Promise.all([this.cli.listGlobal(), this.hosts.list()]);
    const workshops: WorkshopView[] = [];

    for (const row of rows) {
      if (row.status === "pending") continue;
      let info: WorkshopDetails;
      try {
        info = await this.cli.info(row.project, row.name);
      } catch {
        continue;
      }

      const project = info.project ?? row.project;
      const host = hosts.find(
        (entry) =>
          entry.metadata["managed-by"] === MANAGED_BY &&
          entry.metadata["workshop-project"] === project &&
          entry.metadata["workshop-name"] === row.name,
      );
      if (!hasPaseo(info) && !host) continue;

      workshops.push({
        name: row.name,
        project,
        label: `${basename(project)}/${row.name}`,
        status: info.status || row.status,
        hostname: info.hostname,
        host: host
          ? {
              registrationId: host.registrationId,
              enabled: host.enabled,
              status: host.status,
              disabledBy: host.metadata["disabled-by"],
              mode: host.metadata["host-mode"],
            }
          : undefined,
      });
    }

    return workshops;
  }

  async runWorkshopAction(
    project: string,
    name: string,
    action: "start" | "stop",
  ): Promise<void> {
    if (action === "start") {
      await this.cli.start(project, name);
    } else {
      await this.cli.stop(project, name);
    }
    await this.sync();
  }

  async setHostEnabled(registrationId: string, enabled: boolean): Promise<void> {
    const hosts = await this.hosts.list();
    const host = hosts.find(
      (entry) =>
        entry.registrationId === registrationId &&
        entry.metadata["managed-by"] === MANAGED_BY,
    );
    if (!host) throw new Error(`host ${registrationId} is not managed by paseo-workshop`);

    if (enabled) {
      await this.hosts.update(registrationId, {
        setMetadata: { "host-mode": "enabled" },
        removeMetadata: ["disabled-by"],
      });
      await this.hosts.setEnabled(registrationId, true);
    } else {
      await this.hosts.update(registrationId, {
        setMetadata: { "host-mode": "disabled", "disabled-by": "user" },
      });
      await this.hosts.setEnabled(registrationId, false);
    }
    await this.sync();
  }

  async setHostAuto(registrationId: string): Promise<void> {
    const hosts = await this.hosts.list();
    const host = hosts.find(
      (entry) =>
        entry.registrationId === registrationId &&
        entry.metadata["managed-by"] === MANAGED_BY,
    );
    if (!host) throw new Error(`host ${registrationId} is not managed by paseo-workshop`);

    await this.hosts.update(registrationId, {
      removeMetadata: ["host-mode", "disabled-by"],
    });
    await this.sync();
  }

  private async configuredInterval(): Promise<number> {
    if (!this.settings) return DEFAULT_INTERVAL_MS;
    try {
      const state = await this.settings.read();
      return state.status === "ready"
        ? Math.max(1, state.values.pollSeconds) * 1000
        : DEFAULT_INTERVAL_MS;
    } catch (error) {
      this.log(`settings read failed: ${messageOf(error)}`);
      return DEFAULT_INTERVAL_MS;
    }
  }

  private async applySettings(): Promise<void> {
    const next = await this.configuredInterval();
    if (next === this.intervalMs) return;
    this.intervalMs = next;
    this.startTimer();
  }

  private startTimer(): void {
    clearInterval(this.timer);
    if (this.stopped) return;
    this.timer = setInterval(() => {
      void this.sync().catch((error) => this.log(`sync failed: ${messageOf(error)}`));
    }, this.intervalMs);
    this.timer.unref?.();
  }

  private sync(): Promise<SyncResult> {
    if (this.running) return this.running;
    this.running = this.syncOnce().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async syncOnce(): Promise<SyncResult> {
    const [rows, hosts] = await Promise.all([this.cli.listGlobal(), this.hosts.list()]);
    const existing = hosts.filter((host) => host.metadata["managed-by"] === MANAGED_BY);
    const byKey = new Map<string, HostRecord>();
    for (const host of existing) {
      const project = host.metadata["workshop-project"];
      const name = host.metadata["workshop-name"];
      if (project && name) byKey.set(this.key(project, name), host);
    }

    const desired = new Map<string, DesiredHost>();
    const seen = new Set<string>();

    for (const row of rows) {
      if (row.status === "pending") continue;
      let info: WorkshopDetails;
      try {
        info = await this.cli.info(row.project, row.name);
      } catch (error) {
        this.log(`workshop info ${row.name} failed: ${messageOf(error)}`);
        continue;
      }

      const project = info.project ?? row.project;
      const key = this.key(project, row.name);
      seen.add(key);
      const state = info.status || row.status;
      const enabled = (state === "ready" || state === "waiting") && hasPaseo(info);
      const hostname = info.hostname ?? byKey.get(key)?.metadata["workshop-hostname"];

      if (!hasPaseo(info) && !byKey.has(key)) continue;
      desired.set(key, {
        key,
        project,
        name: row.name,
        label: `${basename(project)}/${row.name}`,
        hostname,
        enabled,
        state: hasPaseo(info) ? state : "no-paseo",
      });
    }

    for (const host of existing) {
      const project = host.metadata["workshop-project"];
      const name = host.metadata["workshop-name"];
      if (!project || !name) continue;
      const key = this.key(project, name);
      if (seen.has(key)) continue;

      let info: WorkshopDetails | undefined;
      let gone = false;
      if (!this.cli.projectExists(project)) {
        gone = true;
      } else {
        // `workshop remove` keeps the definition and turns the workshop Off.
        // Global list omits Off workshops, so inspect the project list to tell
        // a removed workshop from a merely stopped one.
        try {
          const projectRows = await this.cli.listProject(project);
          const local = projectRows.find((row) => row.name === name);
          if (local?.status === "off") gone = true;
        } catch (error) {
          this.log(`workshop list ${name} failed: ${messageOf(error)}`);
        }

        if (!gone) {
          try {
            info = await this.cli.info(project, name);
          } catch (error) {
            const message = messageOf(error);
            if (/not found|no workshop|unknown workshop/i.test(message)) {
              gone = true;
            } else {
              this.log(`workshop info ${name} failed: ${message}`);
              continue;
            }
          }
        }
      }

      if (gone) {
        await this.handleMissing(host);
        continue;
      }
      if (!info) continue;

      const state = info.status;
      const enabled = (state === "ready" || state === "waiting") && hasPaseo(info);
      const infoProject = info.project ?? project;
      desired.set(key, {
        key,
        project: infoProject,
        name,
        label: `${basename(infoProject)}/${name}`,
        hostname: info.hostname ?? host.metadata["workshop-hostname"],
        enabled,
        state: hasPaseo(info) ? state : "no-paseo",
      });
    }

    for (const target of desired.values()) {
      await this.apply(byKey.get(target.key), target);
    }

    return {
      workshops: rows.length,
      managed: hosts.filter((host) => host.metadata["managed-by"] === MANAGED_BY).length,
    };
  }

  private async handleMissing(host: HostRecord): Promise<void> {
    const missingSince = host.metadata["missing-since"];
    const since = missingSince ? Date.parse(missingSince) : Number.NaN;
    if (Number.isFinite(since) && Date.now() - since > this.removeAfterMs) {
      await this.hosts.remove(host.registrationId);
      this.log(`removed ${host.metadata["workshop-name"] ?? host.registrationId} (workshop gone)`);
      return;
    }

    const setMetadata: Record<string, string> = {
      "managed-by": MANAGED_BY,
      "workshop-state": "missing",
    };
    if (!missingSince) setMetadata["missing-since"] = new Date().toISOString();
    if (host.enabled) setMetadata["disabled-by"] = "plugin";

    const patch: HostPatch = {};
    if (Object.entries(setMetadata).some(([key, value]) => host.metadata[key] !== value)) {
      patch.setMetadata = setMetadata;
    }
    if (host.enabled) patch.enabled = false;
    if (patch.setMetadata || patch.enabled !== undefined) {
      await this.updateHost(host, patch);
    }
  }

  private async apply(host: HostRecord | undefined, target: DesiredHost): Promise<void> {
    if (!host) {
      if (!target.enabled || !target.hostname) return;
      await this.hosts.add({
        connection: this.connection(target.hostname),
        label: target.label,
        metadata: {
          "managed-by": MANAGED_BY,
          "workshop-project": target.project,
          "workshop-name": target.name,
          "workshop-hostname": target.hostname,
          "workshop-state": target.state,
        },
      });
      return;
    }

    const setMetadata: Record<string, string> = {
      "managed-by": MANAGED_BY,
      "workshop-project": target.project,
      "workshop-name": target.name,
      "workshop-state": target.state,
    };
    if (target.hostname) setMetadata["workshop-hostname"] = target.hostname;
    for (const key of Object.keys(setMetadata)) {
      if (host.metadata[key] === setMetadata[key]) delete setMetadata[key];
    }

    const hostMode = host.metadata["host-mode"];
    const wantEnabled =
      hostMode === "enabled" ? true : hostMode === "disabled" ? false : target.enabled;

    const removeMetadata: string[] = [];
    if (host.metadata["missing-since"] !== undefined) removeMetadata.push("missing-since");
    if (wantEnabled && host.metadata["disabled-by"] !== undefined) {
      removeMetadata.push("disabled-by");
    }

    const patch: HostPatch = {};
    const identityMismatch = wantEnabled && host.error?.code === "server_id_mismatch";
    if (target.hostname && (target.hostname !== host.metadata["workshop-hostname"] || identityMismatch)) {
      patch.connection = this.connection(target.hostname);
    }
    if (identityMismatch) {
      // A refresh can recreate the daemon with a new server id even though the
      // SSH target is unchanged. Paseo treats that as a terminal identity error,
      // so replace the identity for a host this plugin owns.
      patch.replaceIdentity = true;
    }
    if (!wantEnabled && host.enabled) {
      patch.enabled = false;
      setMetadata["disabled-by"] = hostMode === "disabled" ? "user" : "plugin";
    } else if (wantEnabled && !host.enabled) {
      patch.enabled = true;
    }
    if (Object.keys(setMetadata).length > 0) patch.setMetadata = setMetadata;
    if (removeMetadata.length > 0) patch.removeMetadata = removeMetadata;

    if (patch.connection || patch.enabled !== undefined || patch.setMetadata || patch.removeMetadata) {
      await this.updateHost(host, patch);
    }
  }

  private async updateHost(host: HostRecord, patch: HostPatch): Promise<void> {
    try {
      await this.hosts.update(host.registrationId, patch);
    } catch (error) {
      if (patch.connection && isIdentityError(error)) {
        await this.hosts.update(host.registrationId, { ...patch, replaceIdentity: true });
        return;
      }
      throw error;
    }
  }

  private connection(hostname: string): string {
    return `ssh://workshop@${hostname}?daemonPort=${this.daemonPort}`;
  }

  private key(project: string, name: string): string {
    return `${project}\u0000${name}`;
  }

  private log(message: string): void {
    console.log(`[paseo-workshop] ${message}`);
  }
}
