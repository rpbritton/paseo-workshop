import { describe, expect, it } from "vitest";
import { parseGlobalList, parseWorkshopInfo } from "../server/workshop";

describe("parseGlobalList", () => {
  it("parses tabwriter rows and lowercases status", () => {
    const out = [
      "/home/me/src/app    dev    Ready    -",
      "~/other repo    web    Pending  refreshing",
      "short line",
    ].join("\n");
    expect(parseGlobalList(out)).toEqual([
      { project: "/home/me/src/app", name: "dev", status: "ready", notes: "-" },
      { project: expect.stringContaining("other repo"), name: "web", status: "pending", notes: "refreshing" },
    ]);
  });

  it("ignores ANSI colour sequences", () => {
    const out = "\u001b[1m/home/me/app\u001b[0m    dev    Ready    -";
    expect(parseGlobalList(out)[0]?.name).toBe("dev");
  });
});

describe("parseWorkshopInfo", () => {
  it("reads hostname, status, project and SDK names", () => {
    const yaml = [
      "name: dev",
      "base: ubuntu@24.04",
      "project: /home/me/app",
      "hostname: dev.app.wp",
      "status: Ready",
      "runtime: lxd-container",
      "notes: --",
      "sdks:",
      "  system:",
      "    installed: (1)",
      "  paseo:",
      "    installed: (1)",
    ].join("\n");
    expect(parseWorkshopInfo(yaml, "/fallback", "fallback")).toEqual({
      name: "dev",
      project: "/home/me/app",
      hostname: "dev.app.wp",
      status: "ready",
      sdks: { system: { installed: "(1)" }, paseo: { installed: "(1)" } },
    });
  });

  it("tolerates missing optional fields", () => {
    expect(parseWorkshopInfo("name: dev\nstatus: Off\n", "/p", "dev")).toEqual({
      name: "dev",
      project: "/p",
      hostname: undefined,
      status: "off",
      sdks: {},
    });
  });
});
