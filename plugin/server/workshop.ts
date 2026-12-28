import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const ANSI = /\u001b\[[0-9;]*m/g;

export interface WorkshopRow {
  project: string;
  name: string;
  status: string;
  notes: string;
}

export interface WorkshopDetails {
  name: string;
  project?: string;
  hostname?: string;
  status: string;
  sdks: Record<string, unknown>;
}

export function expandHome(path: string): string {
  if (path === "~") return homedir();
  if (path.startsWith("~/")) return join(homedir(), path.slice(2));
  return path;
}

function stripAnsi(value: string): string {
  return value.replace(ANSI, "");
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length >= 2 && trimmed.startsWith('"') && trimmed.endsWith('"')) {
    try {
      return JSON.parse(trimmed) as string;
    } catch {
      return trimmed.slice(1, -1);
    }
  }
  if (trimmed.length >= 2 && trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'");
  }
  return trimmed;
}

/** Parse `workshop list --global --no-headers`. Columns are tabwriter-padded. */
export function parseGlobalList(stdout: string): WorkshopRow[] {
  const rows: WorkshopRow[] = [];
  for (const raw of stripAnsi(stdout).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const columns = line.split(/\s{2,}/);
    if (columns.length < 3) continue;
    const [project, name, status, ...rest] = columns;
    if (!project || !name || !status) continue;
    rows.push({
      project: expandHome(project),
      name,
      status: status.toLowerCase(),
      notes: rest.join("  "),
    });
  }
  return rows;
}

export function parseWorkshopInfo(stdout: string, fallbackProject: string, fallbackName: string): WorkshopDetails {
  let name = fallbackName;
  let project = fallbackProject;
  let hostname: string | undefined;
  let status = "";
  const sdks: Record<string, unknown> = {};
  let inSdks = false;

  for (const raw of stripAnsi(stdout).split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const indent = raw.length - raw.trimStart().length;
    const line = raw.trim();

    if (indent === 0) {
      inSdks = false;
      const colon = line.indexOf(":");
      if (colon < 0) continue;
      const key = line.slice(0, colon);
      const value = unquote(line.slice(colon + 1));
      if (key === "name") name = value;
      else if (key === "project") project = expandHome(value);
      else if (key === "hostname") hostname = value;
      else if (key === "status") status = value.toLowerCase();
      else if (key === "sdks") inSdks = true;
      continue;
    }

    if (inSdks && indent === 2) {
      const colon = line.indexOf(":");
      if (colon <= 0) continue;
      const sdkName = line.slice(0, colon);
      if (line.slice(colon + 1).trim() === "") sdks[sdkName] = {};
    }
  }

  return { name, project, hostname, status, sdks };
}

export class WorkshopCli {
  constructor(private readonly command = "workshop") {}

  private env(): NodeJS.ProcessEnv {
    return { ...process.env, NO_COLOR: "1", TERM: "dumb" };
  }

  async listGlobal(): Promise<WorkshopRow[]> {
    const { stdout } = await execCommand(
      this.command,
      ["list", "--global", "--no-headers"],
      { timeout: 15_000, maxBuffer: 1_000_000, env: this.env() },
    );
    return parseGlobalList(stdout);
  }

  async listProject(project: string): Promise<WorkshopRow[]> {
    const { stdout } = await execCommand(
      this.command,
      ["list", "--no-headers"],
      {
        cwd: expandHome(project),
        timeout: 15_000,
        maxBuffer: 1_000_000,
        env: this.env(),
      },
    );
    return parseGlobalList(stdout);
  }

  async info(project: string, name: string): Promise<WorkshopDetails> {
    const { stdout } = await execCommand(
      this.command,
      ["info", name],
      { cwd: expandHome(project), timeout: 15_000, maxBuffer: 1_000_000, env: this.env() },
    );
    return parseWorkshopInfo(stdout, project, name);
  }

  async start(project: string, name: string): Promise<void> {
    await execCommand(this.command, ["start", name], {
      cwd: expandHome(project),
      timeout: 120_000,
      maxBuffer: 1_000_000,
      env: this.env(),
    });
  }

  async stop(project: string, name: string): Promise<void> {
    await execCommand(this.command, ["stop", name], {
      cwd: expandHome(project),
      timeout: 120_000,
      maxBuffer: 1_000_000,
      env: this.env(),
    });
  }

  projectExists(project: string): boolean {
    return existsSync(expandHome(project));
  }
}
