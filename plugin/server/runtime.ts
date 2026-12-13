import type { HostSummary, HostUpdate, PaseoApi } from "@getpaseo/client";
import type { DaemonClient } from "@getpaseo/client/internal/daemon-client";
import type { PluginSettings } from "@getpaseo/plugin/server";
import { basename } from "node:path";
import { connectLocalApi, defaultPaseoHome } from "./local-api";
import { settingsDefinition } from "../shared/settings";
import { WorkshopCli, type WorkshopDetails } from "./workshop";

const MANAGED_BY = "paseo-workshop";
const DEFAULT_INTERVAL_MS = 15_000;
const DEFAULT_REMOVE_AFTER_MS = 10 * 60_000;
const DEFAULT_DAEMON_PORT = 6767;
const APP_VERSION = "0.1.0";

export interface SyncResult {
  workshops: number;
  managed: number;
}

interface DesiredHost {
  sourceKey: string;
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
  private readonly paseoHome: string;
  private intervalMs: number;
  private readonly removeAfterMs: number;
  private readonly daemonPort: number;
  private timer?: NodeJS.Timeout;
  private settings?: PluginSettings<typeof settingsDefinition.schema>;
  private unsubscribeSettings?: () => void;
  private stopped = false;
  private running?: Promise<SyncResult>;
  private api?: PaseoApi;
  private client?: DaemonClient;
  private connecting?: Promise<PaseoApi>;

  constructor(options: {
    cli?: WorkshopCli;
    paseoHome?: string;
    intervalMs?: number;
    removeAfterMs?: number;
    daemonPort?: number;
  } = {}) {
    this.cli = options.cli ?? new WorkshopCli();
    this.paseoHome = options.paseoHome ?? defaultPaseoHome();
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
    await this.disposeApi();
  }

  async syncNow(): Promise<SyncResult> {
    return this.sync();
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

  private async disposeApi(): Promise<void> {
    const api = this.api;
    const client = this.client;
    this.api = undefined;
    this.client = undefined;
    this.connecting = undefined;
    await api?.dispose().catch(() => {});
    await client?.close().catch(() => {});
  }

  private async ensureApi(): Promise<PaseoApi> {
    if (this.api) return this.api;
    if (!this.connecting) {
      this.connecting = connectLocalApi(this.paseoHome, APP_VERSION)
        .then(({ api, client }) => {
          this.api = api;
          this.client = client;
          return api;
        })
        .finally(() => {
          this.connecting = undefined;
        });
    }
    return this.connecting;
  }

  private sync(): Promise<SyncResult> {
    if (this.running) return this.running;
    this.running = this.syncOnce().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  private async syncOnce(): Promise<SyncResult> {
    const api = await this.ensureApi();
    const [rows, directory] = await Promise.all([this.cli.listGlobal(), api.hosts.list()]);
    const existing = directory.hosts.filter((host) => host.metadata["managed-by"] === MANAGED_BY);
    const byKey = new Map(existing.map((host) => [host.source.key, host]));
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
      const key = this.sourceKey(project, row.name);
      seen.add(key);
      const state = info.status || row.status;
      const enabled = (state === "ready" || state === "waiting") && hasPaseo(info);
      const hostname = info.hostname ?? byKey.get(key)?.metadata["workshop-hostname"];

      if (!hasPaseo(info) && !byKey.has(key)) continue;
      desired.set(key, {
        sourceKey: key,
        project,
        name: row.name,
        label: `${basename(project)}/${row.name}`,
        hostname,
        enabled,
        state: hasPaseo(info) ? state : "no-paseo",
      });
    }

    for (const host of existing) {
      if (seen.has(host.source.key)) continue;
      const project = host.metadata["workshop-project"];
      const name = host.metadata["workshop-name"];
      if (!project || !name) continue;

      let info: WorkshopDetails | undefined;
      let gone = false;
      if (!this.cli.projectExists(project)) {
        gone = true;
      } else {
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

      if (gone) {
        await this.handleMissing(api, host);
        continue;
      }
      if (!info) continue;

      const state = info.status;
      const enabled = (state === "ready" || state === "waiting") && hasPaseo(info);
      const infoProject = info.project ?? project;
      desired.set(host.source.key, {
        sourceKey: host.source.key,
        project: infoProject,
        name,
        label: `${basename(infoProject)}/${name}`,
        hostname: info.hostname ?? host.metadata["workshop-hostname"],
        enabled,
        state: hasPaseo(info) ? state : "no-paseo",
      });
    }

    for (const target of desired.values()) {
      await this.apply(api, byKey.get(target.sourceKey), target);
    }

    return {
      workshops: rows.length,
      managed: directory.hosts.filter((host) => host.metadata["managed-by"] === MANAGED_BY).length,
    };
  }

  private async handleMissing(api: PaseoApi, host: HostSummary): Promise<void> {
    const missingSince = host.metadata["missing-since"];
    const since = missingSince ? Date.parse(missingSince) : Number.NaN;
    if (Number.isFinite(since) && Date.now() - since > this.removeAfterMs) {
      await api.hosts.remove(host.registrationId);
      this.log(`removed ${host.metadata["workshop-name"] ?? host.registrationId} (workshop gone)`);
      return;
    }

    const metadata: Record<string, string> = {
      ...host.metadata,
      "managed-by": MANAGED_BY,
      "workshop-state": "missing",
      "missing-since": Number.isFinite(since) ? missingSince! : new Date().toISOString(),
    };
    if (host.enabled) metadata["disabled-by"] = "plugin";
    const patch: HostUpdate = {};
    if (JSON.stringify(metadata) !== JSON.stringify(host.metadata)) patch.metadata = metadata;
    if (host.enabled) patch.enabled = false;
    if (patch.metadata || patch.enabled !== undefined) {
      await this.updateHost(api, host, patch);
    }
  }

  private async apply(api: PaseoApi, host: HostSummary | undefined, target: DesiredHost): Promise<void> {
    if (!host) {
      if (!target.enabled || !target.hostname) return;
      await api.hosts.add({
        connection: this.connection(target.hostname),
        label: target.label,
        metadata: {
          "managed-by": MANAGED_BY,
          "workshop-project": target.project,
          "workshop-name": target.name,
          "workshop-hostname": target.hostname,
          "workshop-state": target.state,
        },
        sourceKey: target.sourceKey,
      });
      return;
    }

    const metadata: Record<string, string> = {
      ...host.metadata,
      "managed-by": MANAGED_BY,
      "workshop-project": target.project,
      "workshop-name": target.name,
      "workshop-state": target.state,
    };
    delete metadata["missing-since"];
    if (target.hostname) metadata["workshop-hostname"] = target.hostname;
    if (target.enabled) delete metadata["disabled-by"];

    const patch: HostUpdate = {};
    if (target.hostname && target.hostname !== host.metadata["workshop-hostname"]) {
      patch.connection = this.connection(target.hostname);
    }
    if (!target.enabled && host.enabled) {
      patch.enabled = false;
      metadata["disabled-by"] = "plugin";
    } else if (target.enabled && !host.enabled && host.metadata["disabled-by"] === "plugin") {
      patch.enabled = true;
    }
    if (JSON.stringify(metadata) !== JSON.stringify(host.metadata)) patch.metadata = metadata;

    if (patch.connection !== undefined || patch.enabled !== undefined || patch.metadata !== undefined) {
      await this.updateHost(api, host, patch);
    }
  }

  private async updateHost(api: PaseoApi, host: HostSummary, patch: HostUpdate): Promise<void> {
    try {
      await api.hosts.update(host.registrationId, patch);
    } catch (error) {
      if (patch.connection && isIdentityError(error)) {
        await api.hosts.update(host.registrationId, { ...patch, replaceIdentity: true });
        return;
      }
      throw error;
    }
  }

  private connection(hostname: string): string {
    return `ssh://workshop@${hostname}?daemonPort=${this.daemonPort}`;
  }

  private sourceKey(project: string, name: string): string {
    return `workshop:${project}:${name}`;
  }

  private log(message: string): void {
    console.log(`[paseo-workshop] ${message}`);
  }
}
