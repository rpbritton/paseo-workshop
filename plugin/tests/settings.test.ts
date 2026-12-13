import { describe, expect, it } from "vitest";
import { settingsDefinition } from "../shared/settings";

describe("settings", () => {
  it("defaults the poll interval to 15 seconds", () => {
    expect(settingsDefinition.schema.parse({})).toEqual({ pollSeconds: 15 });
  });

  it("accepts the documented bounds", () => {
    expect(settingsDefinition.schema.parse({ pollSeconds: 5 }).pollSeconds).toBe(5);
    expect(settingsDefinition.schema.parse({ pollSeconds: 3600 }).pollSeconds).toBe(3600);
    expect(() => settingsDefinition.schema.parse({ pollSeconds: 4 })).toThrow();
    expect(() => settingsDefinition.schema.parse({ pollSeconds: 3601 })).toThrow();
  });
});
