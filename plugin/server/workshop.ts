import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parse as parseYaml } from "yaml";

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
  const parsed = parseYaml(stripAnsi(stdout)) as Record<string, unknown> | null;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("workshop info did not return a YAML mapping");
  }
  const sdks = parsed.sdks;
  return {
    name: typeof parsed.name === "string" ? parsed.name : fallbackName,
    project: typeof parsed.project === "string" ? expandHome(parsed.project) : fallbackProject,
    hostname: typeof parsed.hostname === "string" ? parsed.hostname : undefined,
    status: typeof parsed.status === "string" ? parsed.status.toLowerCase() : "",
    sdks: sdks && typeof sdks === "object" && !Array.isArray(sdks) ? (sdks as Record<string, unknown>) : {},
  };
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

  async info(project: string, name: string): Promise<WorkshopDetails> {
    const { stdout } = await execCommand(
      this.command,
      ["info", name],
      { cwd: expandHome(project), timeout: 15_000, maxBuffer: 1_000_000, env: this.env() },
    );
    return parseWorkshopInfo(stdout, project, name);
  }

  projectExists(project: string): boolean {
    return existsSync(expandHome(project));
  }
}
