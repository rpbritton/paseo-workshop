import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";

export interface HostRecord {
  registrationId: string;
  serverId?: string | null;
  label?: string | null;
  metadata: Record<string, string>;
  enabled: boolean;
  status: string;
  source: { id: string; key: string };
  targetDescription?: string;
  error?: { code: string; message: string } | null;
}

export interface HostAddInput {
  connection: string;
  label?: string;
  metadata: Record<string, string>;
}

export interface HostPatch {
  connection?: string;
  label?: string;
  enabled?: boolean;
  setMetadata?: Record<string, string>;
  removeMetadata?: string[];
  replaceIdentity?: boolean;
}

interface Invocation {
  command: string;
  prefix: string[];
}

function invocations(): Invocation[] {
  const result: Invocation[] = [];
  const configured = process.env.PASEO_CLI?.trim();
  if (configured) result.push({ command: configured, prefix: [] });

  const bundled = join(dirname(process.execPath), "..", "lib", "node_modules", "@getpaseo", "cli", "dist", "index.js");
  if (existsSync(bundled)) result.push({ command: process.execPath, prefix: [bundled] });

  if (existsSync("/snap/bin/paseo-desktop.paseo")) {
    result.push({ command: "/snap/bin/paseo-desktop.paseo", prefix: [] });
  }
  if (existsSync("/snap/bin/paseo")) result.push({ command: "/snap/bin/paseo", prefix: [] });
  result.push({ command: "paseo-desktop.paseo", prefix: [] });
  result.push({ command: "paseo", prefix: [] });
  return result;
}

function metaArgs(values: Record<string, string>): string[] {
  return Object.entries(values).flatMap(([key, value]) => ["--meta", `${key}=${value}`]);
}

export class PaseoHosts {
  private async run(args: string[]): Promise<void> {
    let lastError: unknown;
    for (const invocation of invocations()) {
      try {
        await execCommand(invocation.command, [...invocation.prefix, ...args], {
          timeout: 30_000,
          maxBuffer: 1_000_000,
          env: { ...process.env, NO_COLOR: "1" },
        });
        return;
      } catch (error) {
        lastError = error;
        if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
      }
    }
    throw new Error(
      `paseo CLI not found (${lastError instanceof Error ? lastError.message : String(lastError)})`,
    );
  }

  async list(): Promise<HostRecord[]> {
    let stdout = "";
    let lastError: unknown;
    for (const invocation of invocations()) {
      try {
        const result = await execCommand(
          invocation.command,
          [...invocation.prefix, "host", "ls", "--json"],
          { timeout: 30_000, maxBuffer: 4_000_000, env: { ...process.env, NO_COLOR: "1" } },
        );
        stdout = result.stdout;
        break;
      } catch (error) {
        lastError = error;
        if ((error as NodeJS.ErrnoException | null)?.code !== "ENOENT") throw error;
      }
    }
    if (!stdout) {
      throw new Error(
        `paseo CLI not found (${lastError instanceof Error ? lastError.message : String(lastError)})`,
      );
    }

    const parsed = JSON.parse(stdout) as unknown;
    if (Array.isArray(parsed)) return parsed as HostRecord[];
    if (parsed && typeof parsed === "object" && Array.isArray((parsed as { hosts?: unknown }).hosts)) {
      return (parsed as { hosts: HostRecord[] }).hosts;
    }
    throw new Error("unexpected output from paseo host ls --json");
  }

  async add(input: HostAddInput): Promise<void> {
    const args = ["host", "add", input.connection];
    if (input.label) args.push("--label", input.label);
    args.push(...metaArgs(input.metadata));
    await this.run(args);
  }

  async update(registrationId: string, patch: HostPatch): Promise<void> {
    const args = ["host", "update", registrationId];
    if (patch.connection) args.push("--connection", patch.connection);
    if (patch.replaceIdentity) args.push("--replace-identity");
    if (patch.label) args.push("--label", patch.label);
    if (patch.setMetadata) args.push(...metaArgs(patch.setMetadata));
    for (const key of patch.removeMetadata ?? []) args.push("--remove-meta", key);
    await this.run(args);
  }

  async setEnabled(registrationId: string, enabled: boolean): Promise<void> {
    await this.run(["host", enabled ? "enable" : "disable", registrationId]);
  }

  async remove(registrationId: string): Promise<void> {
    await this.run(["host", "rm", registrationId]);
  }
}
