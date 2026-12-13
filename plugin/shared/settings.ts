import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

export const settingsDefinition = defineSettings({
  id: "settings",
  scope: "host",
  version: 1,
  schema: z.object({
    pollSeconds: z.number().int().min(5).max(3600).default(15),
  }),
});

export type WorkshopSettings = z.infer<typeof settingsDefinition.schema>;
