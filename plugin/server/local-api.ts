import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { createPaseoApi, type PaseoApi } from "@getpaseo/client";
import { DaemonClient } from "@getpaseo/client/internal/daemon-client";

export function defaultPaseoHome(): string {
  return process.env.PASEO_HOME?.trim() || join(homedir(), ".paseo");
}

function localWebSocketUrl(listen: string): string {
  if (listen.startsWith("/")) return `ws+unix://${listen}:/ws`;
  return `ws://${listen.replace(/^https?:\/\//, "")}/ws`;
}

/**
 * The plugin runtime has no PaseoApi in `contribute`. Connect to its own daemon
 * the way the CLI does: pid file + owner-only local credential.
 */
export async function connectLocalApi(
  paseoHome: string,
  appVersion: string,
): Promise<{ api: PaseoApi; client: DaemonClient }> {
  let listen = "127.0.0.1:6767";
  try {
    const pid = JSON.parse(await readFile(join(paseoHome, "paseo.pid"), "utf8")) as {
      listen?: string | null;
    };
    if (pid.listen) listen = pid.listen;
  } catch {
    // Fall back to the default listen address; connect() will report the error.
  }

  const client = new DaemonClient({
    url: localWebSocketUrl(listen),
    clientId: "plugin:paseo-workshop",
    clientType: "cli",
    appVersion,
    connectTimeoutMs: 5_000,
    reconnect: { enabled: true, baseDelayMs: 500, maxDelayMs: 5_000 },
    localCredential: async () => {
      try {
        return (await readFile(join(paseoHome, "local-credential"), "utf8")).trim() || undefined;
      } catch {
        return undefined;
      }
    },
  });

  try {
    await client.connect();
    const api = createPaseoApi(client);
    // The daemon expects an agent directory fetch before other requests.
    await api.agents.list({ page: { limit: 1 } });
    return { api, client };
  } catch (error) {
    await client.close().catch(() => {});
    throw error;
  }
}
