import { chmodSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { PaseoHosts } from "../server/hosts";

const previousCli = process.env.PASEO_CLI;
const previousLog = process.env.FAKE_PASEO_LOG;

afterEach(() => {
  if (previousCli === undefined) delete process.env.PASEO_CLI;
  else process.env.PASEO_CLI = previousCli;
  if (previousLog === undefined) delete process.env.FAKE_PASEO_LOG;
  else process.env.FAKE_PASEO_LOG = previousLog;
});

describe("PaseoHosts", () => {
  it("applies enabled changes through host enable/disable", async () => {
    const dir = mkdtempSync(join(tmpdir(), "paseo-hosts-"));
    const log = join(dir, "calls.log");
    const cli = join(dir, "paseo");
    writeFileSync(
      cli,
      '#!/bin/sh\nprintf "%s\\n" "$*" >> "$FAKE_PASEO_LOG"\n',
    );
    chmodSync(cli, 0o755);
    process.env.PASEO_CLI = cli;
    process.env.FAKE_PASEO_LOG = log;

    await new PaseoHosts().update("reg-1", {
      setMetadata: { "disabled-by": "plugin" },
      enabled: false,
    });

    expect(readFileSync(log, "utf8").trim().split("\n")).toEqual([
      "host update reg-1 --meta disabled-by=plugin",
      "host disable reg-1",
    ]);
  });
});
